import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import {
  targetConfig,
  awsEnvironment,
  projectProfile,
  assertAccount,
  assertAwsConfig,
  reviewAwsPlan,
  assertApproval,
  awsAddresses,
  partialStateIdentity,
} from '../../scripts/aws-safety.mjs';
const target = targetConfig({
  accountId: '123456789012',
  region: 'eu-west-1',
  prefix: 'eventsphere-unit-pilot',
  personalAccountConfirmed: true,
  reservedConcurrency: -1,
});
test('partial scope digest ignores check-result order but binds actual state and check values', () => {
  const lineage = '12345678-1234-1234-1234-123456789012';
  const state = {
    version: 4,
    lineage,
    serial: 1107,
    resources: [
      {
        mode: 'managed',
        type: 'aws_s3_bucket',
        name: 'frontend',
        instances: [{ attributes: { id: 'owned' } }],
      },
    ],
    outputs: { prefix: { value: target.prefix } },
    check_results: [
      { config_addr: 'var.prefix', status: 'pass' },
      { config_addr: 'var.region', status: 'pass' },
    ],
  };
  const baseline = partialStateIdentity(state, lineage);
  const reversed = structuredClone(state);
  reversed.check_results.reverse();
  assert.deepEqual(partialStateIdentity(reversed, lineage), baseline);
  assert.equal(state.check_results[0].config_addr, 'var.prefix');
  for (const change of [
    (s) => {
      s.resources[0].instances[0].attributes.id = 'different';
    },
    (s) => {
      s.outputs.prefix.value = 'different';
    },
    (s) => {
      s.serial++;
    },
    (s) => {
      s.check_results[0].status = 'fail';
    },
  ]) {
    const changed = structuredClone(state);
    change(changed);
    assert.notEqual(
      partialStateIdentity(changed, lineage).sha256,
      baseline.sha256,
    );
  }
  assert.throws(() =>
    partialStateIdentity({ ...state, lineage: 'foreign' }, lineage),
  );
  assert.throws(() =>
    partialStateIdentity(
      {
        ...state,
        resources: [
          { mode: 'managed', type: 'aws_s3_bucket', name: 'session' },
        ],
      },
      lineage,
    ),
  );
});
test('AWS commands require explicit target/personal account, matching STS and project-only credential files', () => {
  for (const bad of [
    {},
    { ...target, region: undefined },
    { ...target, accountId: '000000000000' },
    { ...target, personalAccountConfirmed: false },
    { ...target, prefix: 'other' },
  ])
    assert.throws(() => targetConfig(bad));
  assert.throws(() => assertAccount({ Account: '999999999999' }, target));
  assertAccount({ Account: target.accountId }, target);
  const parent = {
    PATH: 'tools',
    AWS_PROFILE: 'global',
    AWS_ACCESS_KEY_ID: 'test',
    AWS_ENDPOINT_URL: 'http://localhost:4566',
    AWS_ENDPOINT_URL_STS: 'http://localhost:4566',
    AWS_WEB_IDENTITY_TOKEN_FILE: 'outside',
    TF_CLI_ARGS: '-target=other',
    TF_WORKSPACE: 'other',
    HTTPS_PROXY: 'outside',
    DYNAMODB_ENDPOINT: 'http://localhost:4566',
    NODE_TLS_REJECT_UNAUTHORIZED: '0',
    NODE_OPTIONS: '--use-env-proxy',
  };
  const copy = { ...parent };
  const env = awsEnvironment(parent, path.resolve('.'), target);
  assert.deepEqual(parent, copy);
  for (const key of [
    'AWS_ACCESS_KEY_ID',
    'AWS_ENDPOINT_URL',
    'AWS_ENDPOINT_URL_STS',
    'AWS_WEB_IDENTITY_TOKEN_FILE',
    'TF_CLI_ARGS',
    'HTTPS_PROXY',
    'DYNAMODB_ENDPOINT',
    'NODE_OPTIONS',
  ])
    assert.equal(env[key], undefined);
  assert.equal(env.AWS_EC2_METADATA_DISABLED, 'true');
  assert.equal(env.NODE_TLS_REJECT_UNAUTHORIZED, '1');
  assert.equal(env.AWS_PROFILE, 'eventsphere-pilot');
  assert(env.AWS_CONFIG_FILE.endsWith(path.join('.local', 'aws', 'config')));
  assert.equal(env.TF_WORKSPACE, 'default');
  assert(env.TF_DATA_DIR.endsWith(path.join('infra', 'aws', '.terraform')));
  const access =
      '[eventsphere-pilot]\naws_access_key_id=UNIT_ONLY\naws_secret_access_key=UNIT_ONLY\naws_session_token=UNIT_ONLY\n',
    config = '[profile eventsphere-pilot]\nregion=eu-west-1\noutput=json\n';
  assert(projectProfile(access, config, target));
  assert.throws(() =>
    projectProfile(access, config + 'credential_process=outside', target),
  );
  assert.throws(() => projectProfile(access + '[default]\n', config, target));
  assert.throws(() =>
    projectProfile(access, config.replace('eu-west-1', 'us-east-1'), target),
  );
});
test('separate AWS root has exact pilot scope and rejects local endpoints and extra infrastructure', async () => {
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
  assert.equal(
    awsAddresses.size,
    [
      ...Object.values(files)
        .join('\n')
        .matchAll(/resource\s+"[^"]+"\s+"[^"]+"/g),
    ].length,
  );
  assert.throws(() =>
    assertAwsConfig({
      ...files,
      'providers.tf':
        files['providers.tf'] +
        '\nendpoints = { sts = "http://127.0.0.1:4566" }',
    }),
  );
  assert.throws(() =>
    assertAwsConfig({
      ...files,
      'main.tf': files['main.tf'] + '\nresource "aws_s3_bucket" "extra" {}',
    }),
  );
});
test('AWS plan binds account/region/prefix and rejects out-of-scope names, replacements and stale approvals', () => {
  const plan = {
    configuration: {
      provider_config: {
        aws: { full_name: 'registry.terraform.io/hashicorp/aws' },
      },
    },
    variables: Object.fromEntries(
      Object.entries({
        account_id: target.accountId,
        region: target.region,
        prefix: target.prefix,
        reserved_concurrency: -1,
      }).map(([key, value]) => [key, { value }]),
    ),
    resource_changes: [
      {
        address: 'aws_lambda_function.reservation',
        name: 'reservation',
        type: 'aws_lambda_function',
        provider_name: 'registry.terraform.io/hashicorp/aws',
        change: {
          actions: ['create'],
          after: { function_name: target.prefix + '-reservation' },
        },
      },
    ],
  };
  assert.equal(reviewAwsPlan(plan, target).length, 1);
  plan.resource_changes[0].change.after.function_name = 'other';
  assert.throws(() => reviewAwsPlan(plan, target));
  plan.resource_changes[0].change.after.function_name =
    target.prefix + '-reservation';
  plan.resource_changes[0].change.actions = ['delete', 'create'];
  assert.throws(() => reviewAwsPlan(plan, target));
  const review = { planSha256: 'unit-plan-sha' },
    approval = {
      operation: 'apply',
      accountId: target.accountId,
      region: target.region,
      prefix: target.prefix,
      planSha256: review.planSha256,
    };
  assertApproval(approval, review, target, 'apply');
  assert.throws(() =>
    assertApproval(
      { ...approval, planSha256: 'stale' },
      review,
      target,
      'apply',
    ),
  );
  assert.throws(() => assertApproval(approval, review, target, 'destroy'));
});

test('greedy write-resource invocation scopes cover the actual proxy template and narrowly review only the five known replacements', async () => {
  const { gatewayWriteScopes } = await import('../../scripts/aws-safety.mjs');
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
  const target = targetConfig({
    accountId: '123456789012',
    region: 'ap-south-1',
    prefix: 'eventsphere-unit-pilot',
    personalAccountConfirmed: true,
    reservedConcurrency: -1,
  });
  const plan = {
    configuration: {
      provider_config: {
        aws: { full_name: 'registry.terraform.io/hashicorp/aws' },
      },
    },
    variables: Object.fromEntries(
      Object.entries({
        account_id: target.accountId,
        region: target.region,
        prefix: target.prefix,
        reserved_concurrency: -1,
      }).map(([k, v]) => [k, { value: v }]),
    ),
    resource_changes: [],
  };
  for (const [name, [method, service, oldPath]] of Object.entries(
    gatewayWriteScopes,
  )) {
    const base = `arn:aws:execute-api:${target.region}:${target.accountId}:unitapi/pilot/${method}/api/v1/${service}/`;
    const values = {
      action: 'lambda:InvokeFunction',
      principal: 'apigateway.amazonaws.com',
      function_name: target.prefix + '-' + service,
      statement_id: name === 'ticketing_entry' ? 'TicketingEntryRest' : name,
    };
    const row = {
      address: 'aws_lambda_permission.' + name,
      name,
      type: 'aws_lambda_permission',
      provider_name: 'registry.terraform.io/hashicorp/aws',
      change: {
        actions: ['delete', 'create'],
        before: { ...values, source_arn: base + oldPath },
        after: {
          ...values,
          statement_id: name + '_proxy_v1',
          source_arn: base + '*',
        },
      },
    };
    plan.resource_changes = [row];
    assert.equal(reviewAwsPlan(plan, target).length, 1);
    // API Gateway invokes the /service/{proxy+} resource, not the Fastify subroute.
    const glob = (pattern) =>
      new RegExp(
        '^' +
          pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*') +
          '$',
      );
    assert(!glob(base + oldPath).test(base + '{proxy+}'));
    assert(glob(base + '*').test(base + '{proxy+}'));
    const marker = `source_arn    = "\${aws_api_gateway_rest_api.catalogue.execution_arn}/pilot/${method}/api/v1/${service}/*"`;
    assert(files['main.tf'].includes(marker));
    assert.throws(() =>
      assertAwsConfig({
        ...files,
        'main.tf': files['main.tf'].replace(
          marker,
          marker.replace('/' + service + '/*', '/' + service + '/' + oldPath),
        ),
      }),
    );
    for (const mutate of [
      (r) => {
        r.change.after.source_arn = base + '../*';
      },
      (r) => {
        r.change.after.source_arn = base.replace('/pilot/', '/*/') + '*';
      },
      (r) => {
        r.change.after.source_arn = base.replace('unitapi', 'otherapi') + '*';
      },
      (r) => {
        r.change.after.principal = '*';
      },
      (r) => {
        r.change.after.function_name = 'other';
      },
      (r) => {
        r.change.after.qualifier = 'other';
      },
      (r) => {
        r.change.actions = ['delete'];
      },
    ]) {
      const bad = structuredClone(row);
      mutate(bad);
      plan.resource_changes = [bad];
      assert.throws(() => reviewAwsPlan(plan, target));
    }
  }
});
