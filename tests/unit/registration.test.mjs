import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import {
  createHandler,
  runtimeClient,
} from '../../support/attendee-registration/src/handler.ts';
import {
  reviewAwsPlan,
  targetConfig,
  awsAddresses,
  assertAwsConfig,
} from '../../scripts/aws-safety.mjs';
import { sourcePathAllowed } from '../../scripts/source-policy.mjs';
const region = 'eu-west-1';
const event = () => ({
  version: '1',
  region,
  userPoolId: region + '_UnitPool',
  userName: 'synthetic-self-signup',
  triggerSource: 'PostConfirmation_ConfirmSignUp',
  callerContext: { clientId: 'unitpublicclient123' },
  request: {
    userAttributes: {
      sub: 'synthetic-subject-without-uuid-assumptions',
      email: 'synthetic@fixture.invalid',
      email_verified: 'true',
    },
    clientMetadata: {
      group: 'organiser',
      role: 'venue-staff',
      UserPoolId: region + '_Foreign',
      Username: 'another-user',
    },
  },
  response: {},
  providerAdded: { ignored: true },
});
const safe = (e) =>
  e.message.startsWith('Account access setup failed') &&
  !/fixture.invalid|synthetic-self-signup|sensitive-sdk-message/.test(e.stack);
test('verified signup provisions exactly attendee from trusted event, not metadata; duplicate add never removes groups', async () => {
  const calls = [],
    groups = new Set(['existing-group']);
  const handler = createHandler({
      region,
      client: {
        async send(c) {
          calls.push(c.input);
          groups.add(c.input.GroupName);
          return {};
        },
      },
    }),
    value = event(),
    before = structuredClone(value);
  assert.equal(await handler(value), value);
  assert.equal(await handler(value), value);
  assert.deepEqual(value, before);
  assert.deepEqual(
    calls,
    Array(2).fill({
      UserPoolId: value.userPoolId,
      Username: value.userName,
      GroupName: 'attendee',
    }),
  );
  assert.deepEqual([...groups], ['existing-group', 'attendee']);
  value.request.userAttributes.email_verified = true;
  assert.equal(await handler(value), value);
});
test('password reset returns provider event unchanged without email checks or membership calls', async () => {
  const value = {
    ...event(),
    triggerSource: 'PostConfirmation_ConfirmForgotPassword',
    request: { userAttributes: { 'cognito:groups': 'organiser' } },
  };
  let calls = 0;
  const handler = createHandler({
    region,
    client: {
      async send() {
        calls++;
        assert.fail();
      },
    },
  });
  assert.equal(await handler(value), value);
  assert.equal(calls, 0);
});
test('malformed, unverified and wrong-region events never reach SDK; additional provider fields are tolerated', async () => {
  let calls = 0;
  const handler = createHandler({
    region,
    client: {
      async send() {
        calls++;
        return {};
      },
    },
  });
  const base = event();
  for (const value of [
    null,
    {},
    { ...base, version: '2' },
    { ...base, region: 'eu-west-2' },
    { ...base, userPoolId: 'eu-west-2_UnitPool' },
    { ...base, userPoolId: 'eu-west-1_' + 'a'.repeat(55) },
    { ...base, userName: 'with whitespace' },
    { ...base, userName: 'x'.repeat(129) },
    { ...base, callerContext: {} },
    { ...base, triggerSource: 'PreSignUp_SignUp' },
    { ...base, response: null },
    ...[false, 'false', undefined].map((email_verified) => ({
      ...base,
      request: {
        userAttributes: { ...base.request.userAttributes, email_verified },
      },
    })),
    {
      ...base,
      request: {
        userAttributes: {
          email_verified: true,
          email: 'not-an-email',
          sub: 'synthetic',
        },
      },
    },
  ])
    await assert.rejects(handler(value), safe);
  assert.equal(calls, 0);
});
test('SDK failure and non-cooperative timeout are sanitised and bounded, one call per attempt with an abort signal', async () => {
  for (const mode of ['reject', 'stall']) {
    let calls = 0,
      signal;
    const start = Date.now();
    const handler = createHandler({
      region,
      deadlineMs: 30,
      client: {
        async send(_c, o) {
          calls++;
          signal = o.abortSignal;
          if (mode === 'reject')
            throw Error('sensitive-sdk-message synthetic@fixture.invalid');
          return new Promise(() => {});
        },
      },
    });
    await assert.rejects(handler(event()), safe);
    assert.equal(calls, 1);
    assert(Date.now() - start < 300);
    if (mode === 'stall') assert(signal.aborted);
  }
  assert.throws(
    () => createHandler({ region, client: {}, deadlineMs: 3000 }),
    safe,
  );
});
test('provisioning never logs provider events or SDK failures', async (t) => {
  const spies = ['log', 'warn', 'error'].map((name) =>
    t.mock.method(console, name, () => {}),
  );
  const valid = createHandler({
    region,
    client: {
      async send() {
        return {};
      },
    },
  });
  await valid(event());
  const failed = createHandler({
    region,
    client: {
      async send() {
        throw Error('sensitive-sdk-message');
      },
    },
  });
  await assert.rejects(failed(event()), safe);
  for (const spy of spies) assert.equal(spy.mock.callCount(), 0);
});
test('runtime SDK config accepts only regional AWS Lambda context, no local/endpoint/profile fallback', async () => {
  const env = {
    DEPLOYMENT_ENV: 'aws',
    DEPLOYMENT_REGION: region,
    DEPLOYMENT_PREFIX: 'eventsphere-unit-pilot',
    AWS_REGION: region,
    AWS_LAMBDA_FUNCTION_NAME: 'eventsphere-unit-pilot-attendee-registration',
    AWS_ACCESS_KEY_ID: 'unit-key',
    AWS_SECRET_ACCESS_KEY: 'unit-private-value',
    AWS_SESSION_TOKEN: 'unit-session',
  };
  for (const override of [
    { DEPLOYMENT_ENV: 'local' },
    { AWS_LAMBDA_FUNCTION_NAME: undefined },
    { AWS_REGION: 'eu-west-2' },
    { AWS_ACCESS_KEY_ID: 'test' },
    { AWS_SESSION_TOKEN: undefined },
    { AWS_ENDPOINT_URL: 'http://127.0.0.1:4566' },
  ])
    assert.throws(() => runtimeClient({ ...env, ...override }), safe);
  const client = runtimeClient(env);
  try {
    assert.equal(await client.config.region(), region);
    assert.equal(await client.config.maxAttempts(), 1);
    assert.equal(
      (await client.config.endpoint()).hostname,
      'cognito-idp.eu-west-1.amazonaws.com',
    );
  } finally {
    client.destroy();
  }
});
test('prepared trigger graph has no pool dependency in the function chain; exact pool/account grants and five artifacts are guarded', async () => {
  const hcl = await readFile('infra/aws/main.tf', 'utf8');
  const files = Object.fromEntries(
    await Promise.all(
      [
        'frontend.tf',
        'main.tf',
        'outputs.tf',
        'providers.tf',
        'variables.tf',
        'versions.tf',
      ].map(async (name) => [
        name,
        await readFile('infra/aws/' + name, 'utf8'),
      ]),
    ),
  );
  assertAwsConfig(files);
  for (const changed of [
    hcl.replace(
      /(name\s*=\s*"account_type"\s+attribute_data_type\s*=\s*"String"\s+mutable\s*=\s*)false/,
      '$1true',
    ),
    hcl.replace(
      '["email", "custom:account_type"]',
      '["email", "custom:account_type", "custom:role"]',
    ),
    hcl.replace(
      '["sub", "email", "email_verified"]',
      '["sub", "email", "email_verified", "custom:account_type"]',
    ),
  ]) {
    assert.notEqual(changed, hcl);
    assert.throws(() => assertAwsConfig({ ...files, 'main.tf': changed }));
  }
  const block = (type, name) =>
    hcl.split(`resource "${type}" "${name}" {`)[1]?.split(/\nresource "/)[0];
  const fn = block('aws_lambda_function', 'registration'),
    role = block('aws_iam_role', 'registration'),
    logs = block('aws_iam_role_policy', 'registration_logs'),
    policy = block('aws_iam_role_policy', 'registration_attendee'),
    permission = block('aws_lambda_permission', 'registration'),
    pool = block('aws_cognito_user_pool', 'pilot');
  for (const s of [fn, role, logs])
    assert(
      !s.includes('aws_cognito_user_pool.') &&
        !s.includes('registration_attendee'),
    );
  assert(
    pool.includes('post_confirmation = aws_lambda_function.registration.arn') ||
      /post_confirmation\s*=\s*aws_lambda_function.registration.arn/.test(pool),
  );
  assert(/source_arn\s*=\s*aws_cognito_user_pool.pilot.arn/.test(permission));
  assert(/source_account\s*=\s*var.account_id/.test(permission));
  assert(policy.includes('cognito-idp:AdminAddUserToGroup'));
  assert(
    policy.includes('Resource = aws_cognito_user_pool.pilot.arn') ||
      /Resource\s*=\s*aws_cognito_user_pool.pilot.arn/.test(policy),
  );
  assert(!policy.includes('"*"'));
  assert.throws(() =>
    assertAwsConfig({
      ...files,
      'main.tf': hcl.replace(
        policy,
        policy.replace('aws_cognito_user_pool.pilot.arn', '"*"'),
      ),
    }),
  );
  const cyclicFunction = fn.replace(
    /DEPLOYMENT_PREFIX\s*=\s*var.prefix/,
    'DEPLOYMENT_PREFIX = var.prefix, FORBIDDEN_POOL = aws_cognito_user_pool.pilot.id',
  );
  assert.notEqual(cyclicFunction, fn);
  assert.throws(() =>
    assertAwsConfig({ ...files, 'main.tf': hcl.replace(fn, cyclicFunction) }),
  );
  assert(/allow_admin_create_user_only\s*=\s*false/.test(pool));
  assert(/required\s*=\s*true/.test(pool));
  assert(/COGNITO_DEFAULT/.test(pool));
  assert(!/alias_attributes|username_attributes/.test(pool));
  const manifest = JSON.parse(await readFile('package.json', 'utf8'));
  assert(manifest.workspaces.includes('support/attendee-registration'));
  assert.equal(
    manifest.workspaces.filter((s) => s.startsWith('support/')).length,
    1,
  );
  assert(
    manifest.scripts['package:lambda:built'].includes(
      'package-lambda.mjs attendee-registration',
    ),
  );
  assert(manifest.scripts['package:lambda'].includes('npm run build:lambda'));
  assert(
    manifest.scripts['package:lambda'].includes('npm run package:lambda:built'),
  );
  const deploy =
    (await readFile('scripts/local-safety.mjs', 'utf8')) +
    (await readFile('scripts/aws-safety.mjs', 'utf8'));
  assert(
    deploy.includes('support/attendee-registration/dist/lambda/function.zip'),
  );
  for (const name of [
    'registration_lambda_name',
    'registration_role_name',
    'registration_log_group_name',
  ])
    assert(deploy.includes(name));
  assert.equal(
    awsAddresses.size,
    [
      ...Object.values(files)
        .join('\n')
        .matchAll(/resource\s+"/g),
    ].length,
  );
  const target = targetConfig({
      accountId: '123456789012',
      region,
      prefix: 'eventsphere-unit-pilot',
      personalAccountConfirmed: true,
      reservedConcurrency: -1,
    }),
    r = {
      address: 'aws_lambda_function.registration',
      type: 'aws_lambda_function',
      name: 'registration',
      provider_name: 'registry.terraform.io/hashicorp/aws',
      change: {
        actions: ['create'],
        before: null,
        after: {
          function_name: 'eventsphere-unit-pilot-attendee-registration',
        },
      },
    };
  const plan = {
    configuration: { provider_config: { aws: { full_name: r.provider_name } } },
    variables: Object.fromEntries(
      Object.entries({
        account_id: target.accountId,
        region,
        prefix: target.prefix,
        reserved_concurrency: -1,
      }).map(([k, value]) => [k, { value }]),
    ),
    resource_changes: [r],
  };
  assert.equal(reviewAwsPlan(plan, target).length, 1);
  r.change.after.function_name = 'unowned-registration';
  assert.throws(() => reviewAwsPlan(plan, target));
  assert(sourcePathAllowed('support/attendee-registration/src/handler.ts'));
  assert(!sourcePathAllowed('support/other/src/handler.ts'));
  assert(
    !sourcePathAllowed(
      'support/attendee-registration/dist/lambda/function.zip',
    ),
  );
});
