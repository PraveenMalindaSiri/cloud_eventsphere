import {
  issuanceAddresses,
  issuanceName,
  assertIssuanceOutputs,
} from './issuance-safety.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { runnerCredentials, stateIdentity } from './session-safety.mjs';
import {
  hostingAddresses,
  hostingName,
  hostingOutputs,
  assertHostingConfig,
  reviewHostingResource,
  digest,
  frontendBucket,
} from './frontend-safety.mjs';
export const gatewayWriteScopes = {
  catalogue_create: ['POST', 'catalogue', 'organiser/events*'],
  catalogue_edit: ['PUT', 'catalogue', 'organiser/events/*'],
  reservation_confirm: ['POST', 'reservation', 'reservations'],
  capacity_edit: ['PUT', 'reservation', 'organiser/events/*/capacity'],
  ticketing_entry: ['POST', 'ticketing', 'reservations/*/tickets/*/entry'],
};

function reviewedProxyPermissionReplacement(resource, target) {
  const scope = gatewayWriteScopes[resource.name];
  if (
    resource.type !== 'aws_lambda_permission' ||
    !scope ||
    !['delete,create', 'create,delete'].includes(
      resource.change.actions.join(','),
    )
  )
    return false;
  const { before, after } = resource.change;
  const [method, service, oldPath] = scope;
  const prefix = `arn:aws:execute-api:${target.region}:${target.accountId}:`;
  assert(before?.source_arn?.startsWith(prefix), 'Wrong permission target');
  const api = before.source_arn.slice(prefix.length).split('/')[0];
  assert(/^[a-z0-9]+$/.test(api), 'Invalid permission API');
  const base = `${prefix}${api}/pilot/${method}/api/v1/${service}/`;
  assert.equal(before.source_arn, base + oldPath);
  assert.equal(after?.source_arn, base + '*');
  for (const [index, value] of [before, after].entries()) {
    assert.equal(value.action, 'lambda:InvokeFunction');
    assert.equal(value.principal, 'apigateway.amazonaws.com');
    assert.equal(value.function_name, `${target.prefix}-${service}`);
    assert.equal(
      value.statement_id,
      index === 1
        ? resource.name + '_proxy_v1'
        : resource.name === 'ticketing_entry'
          ? 'TicketingEntryRest'
          : resource.name,
    );
    for (const key of [
      'qualifier',
      'source_account',
      'principal_org_id',
      'function_url_auth_type',
      'event_source_token',
    ])
      assert(!value[key], 'Unexpected additional permission qualifier');
    assert(!value.invoked_via_function_url, 'Function URL outside scope');
  }
  return true;
}
export const awsAddresses = new Set([
  ...hostingAddresses,
  ...issuanceAddresses,
  'aws_lambda_function.registration',
  'aws_lambda_permission.registration',
  'aws_cloudwatch_log_group.registration',
  'aws_iam_role.registration',
  'aws_iam_role_policy.registration_logs',
  'aws_iam_role_policy.registration_attendee',
  'aws_api_gateway_method.catalogue_create',
  'aws_api_gateway_integration.catalogue_create',
  'aws_lambda_permission.catalogue_create',
  'aws_api_gateway_method.catalogue_edit',
  'aws_api_gateway_integration.catalogue_edit',
  'aws_lambda_permission.catalogue_edit',
  'aws_api_gateway_method.reservation_confirm',
  'aws_api_gateway_integration.reservation_confirm',
  'aws_lambda_permission.reservation_confirm',
  'aws_api_gateway_method.capacity_edit',
  'aws_api_gateway_integration.capacity_edit',
  'aws_lambda_permission.capacity_edit',
  'aws_api_gateway_method.ticketing_entry',
  'aws_api_gateway_integration.ticketing_entry',
  'aws_lambda_permission.ticketing_entry',
  'aws_cloudwatch_log_group.catalogue',
  'aws_iam_role.catalogue',
  'aws_iam_role_policy.catalogue_logs',
  'aws_lambda_function.catalogue',
  'aws_dynamodb_table.catalogue_events',
  'aws_iam_role_policy.catalogue_reads',
  'aws_api_gateway_rest_api.catalogue',
  'aws_api_gateway_resource.api',
  'aws_api_gateway_resource.v1',
  'aws_api_gateway_resource.catalogue',
  'aws_api_gateway_resource.proxy',
  'aws_api_gateway_method.proxy',
  'aws_api_gateway_integration.proxy',
  'aws_lambda_permission.gateway',
  'aws_api_gateway_deployment.catalogue',
  'aws_api_gateway_stage.pilot',
  'aws_dynamodb_table.reservation_capacity',
  'aws_dynamodb_table.reservations',
  'aws_cloudwatch_log_group.reservation',
  'aws_iam_role.reservation',
  'aws_iam_role_policy.reservation_logs',
  'aws_iam_role_policy.reservation_booking',
  'aws_lambda_function.reservation',
  'aws_api_gateway_resource.reservation',
  'aws_api_gateway_resource.reservation_proxy',
  'aws_api_gateway_method.reservation',
  'aws_api_gateway_integration.reservation',
  'aws_lambda_permission.reservation',
  'aws_api_gateway_method_settings.pilot',
  'aws_cognito_user_pool.pilot',
  'aws_cognito_user_pool_client.spa',
  'aws_cognito_user_pool_domain.pilot',
  'aws_cognito_user_group.attendee',
  'aws_cognito_user_group.organiser',
  'aws_cognito_user_group.venue_staff',
]);
export function targetConfig(value) {
  assert(
    value && typeof value === 'object' && !Array.isArray(value),
    'Missing project target',
  );
  assert(
    Object.keys(value).every((key) =>
      [
        'accountId',
        'region',
        'prefix',
        'personalAccountConfirmed',
        'reservedConcurrency',
      ].includes(key),
    ),
    'Unexpected target fields',
  );
  assert(
    typeof value.accountId === 'string' &&
      /^\d{12}$/.test(value.accountId) &&
      value.accountId !== '000000000000',
    'Set a personal 12-digit account ID locally',
  );
  assert(
    typeof value.region === 'string' &&
      /^[a-z]{2}(?:-[a-z]+){1,2}-[1-9]$/.test(value.region) &&
      !/^(cn-|us-gov-|us-iso)/.test(value.region),
    'Choose an explicit commercial AWS region',
  );
  assert(
    typeof value.prefix === 'string' &&
      /^eventsphere-[a-z0-9][a-z0-9-]{2,24}$/.test(value.prefix),
    'Choose a unique lower-case eventsphere- project/environment prefix',
  );
  assert.equal(
    value.personalAccountConfirmed,
    true,
    'Personal account confirmation required; do not use the lab account',
  );
  assert(
    value.reservedConcurrency === -1,
    'This pilot requires unreserved Lambda concurrency (-1)',
  );
  return { ...value, reservedConcurrency: value.reservedConcurrency };
}
export function providerAuthentication(mode) {
  assert(
    ['local', 'github'].includes(mode),
    'Unknown provider authentication mode',
  );
  return {
    auth_mode: mode,
    credentials_file: mode === 'local' ? '../../.local/aws/credentials' : null,
    config_file: mode === 'local' ? '../../.local/aws/config' : null,
  };
}
export function awsEnvironment(parent, root, target, mode = 'local', settings) {
  assert(
    ['local', 'github'].includes(mode),
    'Unknown explicit authentication mode',
  );
  const temporary =
    mode === 'github' ? runnerCredentials(parent, target, settings) : {};
  const env = Object.fromEntries(
    Object.entries(parent).filter(
      ([key]) =>
        !/^(SQS_|TICKETING_|VITE_|DEPLOYMENT_|COGNITO_|CATALOGUE_|RESERVATION_|DYNAMODB_|NODE_OPTIONS$|NODE_USE_ENV_PROXY$|AWS_|AMAZON_|BOTO|TF_|TERRAFORM_CONFIG|HTTP_PROXY$|HTTPS_PROXY$|ALL_PROXY$|NO_PROXY$|NODE_OPTIONS$|NODE_EXTRA_CA_CERTS$|NODE_TLS_REJECT_UNAUTHORIZED$|NODE_USE_ENV_PROXY$|DYNAMODB_|CATALOGUE_|RESERVATION_|COGNITO_|DEPLOYMENT_|VITE_)/i.test(
          key,
        ),
    ),
  );
  return Object.assign(env, {
    NODE_TLS_REJECT_UNAUTHORIZED: '1',
    ...(mode === 'local' ? { AWS_PROFILE: 'eventsphere-pilot' } : {}),
    AWS_CONFIG_FILE: path.join(
      root,
      mode === 'local' ? '.local/aws/config' : '.local/aws/runner-empty-config',
    ),
    AWS_SHARED_CREDENTIALS_FILE: path.join(
      root,
      mode === 'local'
        ? '.local/aws/credentials'
        : '.local/aws/runner-empty-config',
    ),
    AWS_EC2_METADATA_DISABLED: 'true',
    AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: 'true',
    AWS_SDK_LOAD_CONFIG: '1',
    AWS_PAGER: '',
    AWS_CLI_AUTO_PROMPT: 'off',
    AWS_MAX_ATTEMPTS: '2',
    TF_CLI_CONFIG_FILE: path.join(root, '.local/aws/terraform.rc'),
    TF_DATA_DIR: path.join(root, 'infra/aws/.terraform'),
    TF_WORKSPACE: 'default',
    TF_INPUT: '0',
    TF_IN_AUTOMATION: '1',
    CHECKPOINT_DISABLE: '1',
    ...temporary,
    ...(target
      ? { AWS_REGION: target.region, AWS_DEFAULT_REGION: target.region }
      : {}),
  });
}
export function projectProfile(credentials, config, target) {
  function parse(text, header, allowed) {
    const result = {};
    let section = false;
    for (const line of text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !/^[#;]/.test(line))) {
      if (line.startsWith('[')) {
        assert(
          !section && line === header,
          'Use only the project profile in project-local files',
        );
        section = true;
        continue;
      }
      const entry = /^([a-z_]+)\s*=\s*(\S+)\s*$/.exec(line);
      assert(
        section &&
          entry &&
          allowed.includes(entry[1]) &&
          !Object.hasOwn(result, entry[1]),
        'Unsupported project credential/config entry (no role, process, SSO or fallback profiles)',
      );
      assert(
        !/^(ENTER|REPLACE|CHOOSE)/.test(entry[2]),
        'Populate project credential/config placeholders privately',
      );
      result[entry[1]] = entry[2];
    }
    return result;
  }
  const access = parse(credentials, '[eventsphere-pilot]', [
    'aws_access_key_id',
    'aws_secret_access_key',
    'aws_session_token',
  ]);
  assert(
    access.aws_access_key_id &&
      access.aws_secret_access_key &&
      access.aws_access_key_id !== 'test' &&
      access.aws_secret_access_key !== 'test',
    'Project credentials are missing or dummy values',
  );
  const settings = parse(config, '[profile eventsphere-pilot]', [
    'region',
    'output',
  ]);
  assert.equal(
    settings.region,
    target.region,
    'Project config region must match the target',
  );
  assert.equal(settings.output, 'json', 'Project CLI output must be json');
  // No credential values leave this validation function.
  return true;
}
export function assertAccount(identity, target) {
  assert.equal(
    identity?.Account,
    target.accountId,
    'STS account does not match the configured expected account; aborted',
  );
}
export function assertAwsConfig(files) {
  assert.deepEqual(Object.keys(files).sort(), [
    'frontend.tf',
    'main.tf',
    'outputs.tf',
    'providers.tf',
    'variables.tf',
    'versions.tf',
  ]);
  const all = Object.values(files).join('\n'),
    provider = files['providers.tf'];
  assertHostingConfig(files);
  const historyTable = files['main.tf']
    .split('resource "aws_dynamodb_table" "reservations" {')[1]
    ?.split('\nresource ')[0];
  assert(
    historyTable?.includes('"attendee-by-created"') &&
      historyTable.includes('"attendeeSubject"') &&
      historyTable.includes('"createdAt"') &&
      /non_key_attributes\s*=\s*\["eventId", "quantity", "status"\]/.test(
        historyTable,
      ),
    'Exact minimal history index required',
  );
  assert(
    /attribute_name\s*=\s*"attendeeSubject"\s+key_type\s*=\s*"HASH"/.test(
      historyTable,
    ) &&
      /attribute_name\s*=\s*"createdAt"\s+key_type\s*=\s*"RANGE"/.test(
        historyTable,
      ) &&
      /projection_type\s*=\s*"INCLUDE"/.test(historyTable) &&
      historyTable.includes('"pending-publication"'),
    'History keys/projection and publication index must be preserved',
  );
  const historyGrant = files['main.tf']
    .split('resource "aws_iam_role_policy" "reservation_booking" {')[1]
    ?.split('\nresource ')[0];
  assert(
    historyGrant?.includes(
      'Resource = "${aws_dynamodb_table.reservations.arn}/index/attendee-by-created"',
    ),
    'Reservation needs exact own history index Query grant',
  );
  assert(
    !/\b(?:endpoints|access_key|secret_key)\s*[={]/.test(provider),
    'AWS provider cannot use local endpoints or inline credentials',
  );
  assert(
    !/^\s*(?:module|data|provisioner)\s+"/m.test(all) &&
      !all.includes('local-exec') &&
      !all.includes('remote-exec'),
    'Unexpected AWS infrastructure extension',
  );
  for (const fragment of [
    'profile',
    'shared_credentials_files',
    'shared_config_files',
    'allowed_account_ids',
    'skip_metadata_api_check',
  ])
    assert(provider.includes(fragment), 'Missing AWS provider isolation guard');
  for (const fragment of [
    'var.auth_mode == "local" ? "eventsphere-pilot" : null',
    'var.auth_mode == "local" ? [var.credentials_file] : null',
    'var.auth_mode == "local" ? [var.config_file] : null',
    'allowed_account_ids      = [var.account_id]',
  ])
    assert(
      provider.includes(fragment),
      'Provider authentication must retain explicit reviewed modes',
    );
  assert(
    /backend\s+"s3"\s*\{\s*\}/.test(files['versions.tf']),
    'AWS root requires the reviewed partial shared S3 backend',
  );
  const addresses = [...all.matchAll(/resource\s+"([^"]+)"\s+"([^"]+)"/g)].map(
    (match) => `${match[1]}.${match[2]}`,
  );
  assert.deepEqual(
    addresses.sort(),
    [...awsAddresses].sort(),
    'Unexpected AWS resource scope',
  );
  assert(
    !all.includes('4566') && !all.includes('eventsphere-local-'),
    'AWS config cannot target LocalStack',
  );
  assert(
    /user_pool_tier\s*=\s*"LITE"/.test(all) &&
      /managed_login_version\s*=\s*1\b/.test(all) &&
      /generate_secret\s*=\s*false/.test(all),
    'Explicit Lite/classic/public client required',
  );
  const block = (type, name) =>
    all
      .split(`resource "${type}" "${name}" {`)[1]
      ?.split(/\r?\nresource "/)[0] ?? '';
  const support = block('aws_lambda_function', 'registration');
  for (const chain of [
    support,
    block('aws_iam_role', 'registration'),
    block('aws_iam_role_policy', 'registration_logs'),
  ])
    assert(
      chain &&
        !chain.includes('aws_cognito_user_pool.') &&
        !chain.includes('registration_attendee'),
      'Registration trigger chain must not depend back on its pool',
    );
  const permission = block('aws_lambda_permission', 'registration');
  assert(
    /principal\s*=\s*"cognito-idp.amazonaws.com"/.test(permission) &&
      /source_arn\s*=\s*aws_cognito_user_pool.pilot.arn/.test(permission) &&
      /source_account\s*=\s*var.account_id/.test(permission),
    'Registration invocation must be scoped to the owned pool/account',
  );
  for (const [name, [method, service]] of Object.entries(gatewayWriteScopes)) {
    const grant = block('aws_lambda_permission', name);
    assert(
      grant.includes(
        `source_arn    = "\${aws_api_gateway_rest_api.catalogue.execution_arn}/pilot/${method}/api/v1/${service}/*"`,
      ),
      'Write invocation scope must match its exact greedy API resource',
    );
    assert(
      grant.includes(`statement_id  = "${name}_proxy_v1"`) &&
        /lifecycle\s*\{\s*create_before_destroy\s*=\s*true\s*\}/.test(grant),
      'Proxy permission correction needs a unique statement and safe ordering',
    );
  }
  const grant = block('aws_iam_role_policy', 'registration_attendee');
  assert(
    /Action\s*=\s*\["cognito-idp:AdminAddUserToGroup"\]/.test(grant) &&
      /Resource\s*=\s*aws_cognito_user_pool.pilot.arn/.test(grant) &&
      !grant.includes('"*"'),
    'Registration may only add membership in the exact owned pool',
  );
  assert(
    /read_attributes\s*=\s*\["sub", "email", "email_verified"\]/.test(all) &&
      /write_attributes\s*=\s*\["email", "custom:account_type"\]/.test(all) &&
      /schema\s*\{\s*name\s*=\s*"account_type"\s+attribute_data_type\s*=\s*"String"\s+mutable\s*=\s*false\s+required\s*=\s*false\s+string_attribute_constraints\s*\{\s*min_length\s*=\s*"1"\s+max_length\s*=\s*"16"\s*\}\s*\}/.test(
        all,
      ),
    'Only email and immutable signup intent may be client-writable; intent is not client-readable',
  );
}
export function expectedName(resource, target) {
  if (
    resource.name === 'registration' &&
    [
      'aws_lambda_function',
      'aws_iam_role',
      'aws_cloudwatch_log_group',
    ].includes(resource.type)
  )
    return [
      resource.type === 'aws_lambda_function' ? 'function_name' : 'name',
      (resource.type === 'aws_cloudwatch_log_group' ? '/aws/lambda/' : '') +
        target.prefix +
        '-attendee-registration',
    ];
  if (
    resource.type === 'aws_iam_role_policy' &&
    ['registration_logs', 'registration_attendee'].includes(resource.name)
  )
    return ['name', resource.name.replace('_', '-')];
  const prefix = target.prefix,
    service = resource.name === 'reservation' ? 'reservation' : 'catalogue';
  const names = {
    aws_lambda_function: ['function_name', `${prefix}-${service}`],
    aws_iam_role: ['name', `${prefix}-${service}`],
    aws_cloudwatch_log_group: ['name', `/aws/lambda/${prefix}-${service}`],
    aws_api_gateway_rest_api: ['name', `${prefix}-catalogue`],
    aws_dynamodb_table: [
      'name',
      {
        catalogue_events: `${prefix}-catalogue-events`,
        reservation_capacity: `${prefix}-reservation-capacity`,
        reservations: `${prefix}-reservations`,
      }[resource.name],
    ],
    aws_iam_role_policy: [
      'name',
      {
        catalogue_logs: 'catalogue-logs',
        catalogue_reads: 'catalogue-event-reads',
        reservation_logs: 'reservation-logs',
        reservation_booking: 'reservation-booking',
      }[resource.name],
    ],
    aws_cognito_user_pool: ['name', `${prefix}-users`],
    aws_cognito_user_pool_client: ['name', `${prefix}-spa`],
    aws_cognito_user_pool_domain: ['domain', prefix],
    aws_cognito_user_group: [
      'name',
      {
        attendee: 'attendee',
        organiser: 'organiser',
        venue_staff: 'venue-staff',
      }[resource.name],
    ],
    aws_api_gateway_stage: ['stage_name', 'pilot'],
  };
  return (
    hostingName(resource, target) ??
    issuanceName(resource.type, resource.name, prefix) ??
    names[resource.type]
  );
}
export function reviewAwsPlan(plan, target, destroy = false) {
  assert.equal(
    plan.configuration?.provider_config?.aws?.full_name,
    'registry.terraform.io/hashicorp/aws',
    'Unexpected AWS provider',
  );
  for (const [key, value] of Object.entries({
    account_id: target.accountId,
    region: target.region,
    prefix: target.prefix,
    reserved_concurrency: target.reservedConcurrency,
  }))
    assert.equal(
      plan.variables?.[key]?.value,
      value,
      'Plan target/settings differ from configured target',
    );
  for (const tree of [
    plan.planned_values?.root_module,
    plan.prior_state?.values?.root_module,
  ]) {
    assert(!tree?.child_modules?.length, 'Child AWS module outside scope');
    for (const row of tree?.resources ?? [])
      assert(awsAddresses.has(row.address), 'Out-of-scope AWS state');
  }
  return (plan.resource_changes ?? []).map((resource) => {
    reviewHostingResource(resource, target);
    assert(awsAddresses.has(resource.address), 'Out-of-scope AWS plan');
    assert.equal(resource.provider_name, 'registry.terraform.io/hashicorp/aws');
    assert(
      (!destroy && reviewedProxyPermissionReplacement(resource, target)) ||
        resource.change.actions.every((action) =>
          (destroy
            ? ['no-op', 'delete']
            : ['no-op', 'create', 'update']
          ).includes(action),
        ),
      'Unexpected AWS deletion/replacement; fresh review required',
    );
    for (const value of [resource.change.before, resource.change.after])
      if (value) {
        if (resource.address === 'aws_dynamodb_table.reservations') {
          const indexes = value.global_secondary_index;
          assert.equal(
            indexes?.length,
            2,
            'Reservation needs exactly history and pending-publication indexes',
          );
          const history = indexes.find((i) => i.name === 'attendee-by-created');
          assert(history, 'Missing history index');
          assert.equal(history.projection_type, 'INCLUDE');
          assert.deepEqual([...history.non_key_attributes].sort(), [
            'eventId',
            'quantity',
            'status',
          ]);
          assert.deepEqual(
            history.key_schema
              .map((k) => [k.attribute_name, k.key_type])
              .sort(),
            [
              ['attendeeSubject', 'HASH'],
              ['createdAt', 'RANGE'],
            ],
          );
          assert(
            indexes.some((i) => i.name === 'pending-publication'),
            'Missing publication index',
          );
        }
        const expected = expectedName(resource, target);
        if (expected)
          assert.equal(
            value[expected[0]],
            expected[1],
            'Resource name outside approved project',
          );
      }
    if (
      resource.type === 'aws_cognito_user_pool_client' &&
      resource.change.after
    )
      assert.equal(
        resource.change.after.generate_secret,
        false,
        'No client secret permitted',
      );
    return { address: resource.address, actions: resource.change.actions };
  });
}
export function assertAwsOutputs(out, target) {
  assert.equal(out.attendee_index_name, 'attendee-by-created');
  hostingOutputs(out, target);
  assert.equal(out.owner_index_name, 'organiser-by-start');
  assert.equal(out.account_id, target.accountId);
  assert.equal(out.region, target.region);
  assert.equal(out.prefix, target.prefix);
  for (const [key, suffix] of Object.entries({
    registration_lambda_name: 'attendee-registration',
    registration_role_name: 'attendee-registration',
    lambda_name: 'catalogue',
    role_name: 'catalogue',
    reservation_lambda_name: 'reservation',
    reservation_role_name: 'reservation',
    table_name: 'catalogue-events',
    capacity_table_name: 'reservation-capacity',
    reservation_table_name: 'reservations',
  }))
    assert.equal(out[key], `${target.prefix}-${suffix}`);
  assert.equal(
    out.registration_log_group_name,
    '/aws/lambda/' + out.registration_lambda_name,
  );
  assert.equal(out.log_group_name, `/aws/lambda/${out.lambda_name}`);
  assert.equal(
    out.reservation_log_group_name,
    `/aws/lambda/${out.reservation_lambda_name}`,
  );
  assert.equal(out.index_name, 'published-by-start');
  assert.equal(out.lambda_runtime, 'nodejs24.x');
  assert(/^[a-z0-9]+$/.test(out.api_id), 'Invalid API ID');
  assert.equal(
    out.gateway_base_url,
    `https://${out.api_id}.execute-api.${target.region}.amazonaws.com/pilot`,
    'Unexpected AWS gateway',
  );
  assert.equal(
    out.health_url,
    `${out.gateway_base_url}/api/v1/catalogue/health`,
  );
  assert.equal(
    out.reservation_health_url,
    `${out.gateway_base_url}/api/v1/reservation/health`,
  );
  assert(new RegExp(`^${target.region}_[A-Za-z0-9]+$`).test(out.pool_id));
  assert(/^[a-z0-9]{10,128}$/.test(out.client_id));
  assert.equal(
    out.cognito_domain,
    `https://${target.prefix}.auth.${target.region}.amazoncognito.com`,
  );
  assertIssuanceOutputs(out, {
    prefix: target.prefix,
    region: target.region,
    account: target.accountId,
  });
  return out;
}
export function assertApproval(approval, review, target, operation) {
  assert.deepEqual(
    approval,
    {
      operation,
      accountId: target.accountId,
      region: target.region,
      prefix: target.prefix,
      planSha256: review.planSha256,
      ...(review.hostingScope ? { hostingScope: review.hostingScope } : {}),
      ...(review.frontendCleanup
        ? { frontendCleanupSha256: review.frontendCleanupSha256 }
        : {}),
    },
    'Exact target/plan approval file required after user review',
  );
}

// Recovery is a new reviewed removal plan, never a fabricated successful deployment.
// Terraform state pull may reorder independent check results. Canonicalize only
// that collection for comparison; keep all values and never rewrite state.
export function partialStateIdentity(state, lineage) {
  const identity = stateIdentity(state, lineage, awsAddresses);
  return {
    ...identity,
    sha256: digest({
      ...state,
      check_results:
        state.check_results?.toSorted((a, b) =>
          JSON.stringify(a).localeCompare(JSON.stringify(b)),
        ) ?? state.check_results,
    }),
  };
}
export function partialRemovalScope({
  state,
  target,
  lineage,
  origin,
  review,
  plan,
  planSha256,
  fingerprint,
}) {
  assert(
    origin && review.operation === 'apply',
    'Retained originating apply review required',
  );
  assert.deepEqual(
    review.target,
    target,
    'Originating apply has a foreign target',
  );
  assert.deepEqual(
    review.inputs?.target,
    target,
    'Originating inputs have a foreign target',
  );
  assert(
    origin.planSha256 === planSha256 && review.planSha256 === planSha256,
    'Originating saved apply plan changed',
  );
  assert(
    origin.fingerprint === fingerprint &&
      review.fingerprint === fingerprint &&
      digest(review.inputs) === fingerprint,
    'Originating source/artifacts changed',
  );
  assert.deepEqual(
    origin.state,
    review.state,
    'Originating state review changed',
  );
  assert(origin.state.lineage === lineage, 'Originating lineage differs');
  assert(
    !(plan.prior_state?.values?.root_module?.resources ?? []).length &&
      !(plan.prior_state?.values?.root_module?.child_modules ?? []).length,
    'Missing-marker recovery requires a first apply from empty state',
  );
  const approved = reviewAwsPlan(plan, target);
  assert.deepEqual(
    approved,
    review.summary,
    'Originating apply inventory changed',
  );
  assert(
    approved.every((row) => row.actions.join() === 'create'),
    'Missing-marker recovery requires an all-create reviewed first apply',
  );
  stateIdentity(state, lineage, awsAddresses);
  assert(
    state.serial >= origin.state.serial,
    'Partial state rolled back before the reviewed apply',
  );
  const planned = new Map(
    plan.resource_changes.map((row) => [row.address, row]),
  );
  const resources = state.resources.map((row) => {
    const address = `${row.type}.${row.name}`,
      original = planned.get(address);
    assert(
      original &&
        row.provider === 'provider["registry.terraform.io/hashicorp/aws"]',
      'Foreign partial-state provider/address',
    );
    assert(
      row.instances?.length === 1 &&
        row.instances[0].index_key === undefined &&
        !row.instances[0].deposed,
      'Unexpected indexed/deposed partial resource',
    );
    const attributes = row.instances[0].attributes;
    assert(
      attributes &&
        typeof attributes.id === 'string' &&
        attributes.id.length > 0,
      'Partial resource identity missing',
    );
    const expected = expectedName({ ...row, address }, target);
    if (expected)
      assert.equal(
        attributes[expected[0]],
        expected[1],
        'Partial resource name outside the owned application',
      );
    for (const key of [
      'name',
      'function_name',
      'bucket',
      'domain',
      'role',
      'role_arn',
      'rest_api_id',
      'user_pool_id',
      'group_name',
      'source_arn',
    ])
      if (typeof original.change.after?.[key] === 'string')
        assert.equal(
          attributes[key],
          original.change.after[key],
          'Partial resource differs from the reviewed creation',
        );
    for (const value of Object.values(attributes)) {
      if (typeof value !== 'string' || !value.startsWith('arn:')) continue;
      const arn = /^arn:aws:([^:]+):([^:]*):([^:]*):(.+)$/.exec(value);
      assert(
        arn && (!arn[2] || arn[2] === target.region),
        'Foreign partial-state ARN region',
      );
      if (arn[1] === 's3')
        assert(arn[4] === frontendBucket(target), 'Foreign S3 ARN');
      else if (arn[1] === 'apigateway')
        assert(arn[2] === target.region && arn[3] === '', 'Foreign API ARN');
      else
        assert(
          arn[3] === target.accountId,
          'Foreign partial-state ARN account',
        );
    }
    if (row.type.startsWith('aws_s3_'))
      assert.equal(
        attributes.bucket ?? attributes.id,
        frontendBucket(target),
        'Foreign frontend bucket',
      );
    if (row.type === 'aws_iam_role_policy')
      assert(
        ownedRoleNames(target).includes(attributes.role),
        'Foreign inline-policy role',
      );
    return { address, type: row.type, name: row.name, attributes };
  });
  assert(resources.length > 0, 'No partial resources to review for removal');
  return {
    partial: true,
    originPlanSha256: planSha256,
    state: partialStateIdentity(state, lineage),
    resources,
  };
}
function ownedRoleNames(target) {
  return [
    'catalogue',
    'reservation',
    'reservation-publisher',
    'ticketing',
    'attendee-registration',
    'scheduler',
  ].map((name) => `${target.prefix}-${name}`);
}

export async function assertUnpublishedFrontendEmpty(aws, target) {
  const common = [
    '--bucket',
    frontendBucket(target),
    '--expected-bucket-owner',
    target.accountId,
  ];
  const versioning = await aws(['s3api', 'get-bucket-versioning', ...common], {
    allowMissing: true,
  });
  if (!versioning) return;
  assert(
    !versioning.Status,
    'Versioned partial frontend bucket needs a separate review',
  );
  const listed = await aws([
    's3api',
    'list-objects-v2',
    ...common,
    '--max-keys',
    '1000',
    '--no-paginate',
  ]);
  assert(
    !listed.IsTruncated && (listed.Contents ?? []).length === 0,
    'Missing-marker recovery cannot delete unreviewed frontend objects',
  );
}

export async function verifyPartialRemoval(scope, target, aws) {
  assert(
    scope.partial === true && scope.resources.length > 0,
    'Reviewed partial absence scope required',
  );
  const checks = new Map();
  const add = (args, kind = 'missing', value) =>
    checks.set(JSON.stringify([args, kind, value]), { args, kind, value });
  const id = (value) => {
    assert(
      typeof value === 'string' && value.length > 0 && value.length <= 2048,
      'Absence query has no exact identity',
    );
    return value;
  };
  for (const row of scope.resources) {
    assert(awsAddresses.has(row.address), 'Foreign absence address');
    const a = row.attributes;
    if (row.type.startsWith('aws_api_gateway_'))
      add([
        'apigateway',
        'get-rest-api',
        '--rest-api-id',
        id(row.type === 'aws_api_gateway_rest_api' ? a.id : a.rest_api_id),
      ]);
    else if (row.type.startsWith('aws_s3_'))
      add([
        's3api',
        'head-bucket',
        '--bucket',
        frontendBucket(target),
        '--expected-bucket-owner',
        target.accountId,
      ]);
    else
      switch (row.type) {
        case 'aws_iam_role':
          add(['iam', 'get-role', '--role-name', id(a.name)]);
          break;
        case 'aws_iam_role_policy':
          add([
            'iam',
            'get-role-policy',
            '--role-name',
            id(a.role),
            '--policy-name',
            id(a.name),
          ]);
          break;
        case 'aws_cloudwatch_log_group':
          add(
            [
              'logs',
              'describe-log-groups',
              '--log-group-name-prefix',
              id(a.name),
              '--limit',
              '5',
              '--no-paginate',
            ],
            'logs',
            a.name,
          );
          break;
        case 'aws_lambda_function':
          add([
            'lambda',
            'get-function',
            '--function-name',
            id(a.function_name),
          ]);
          break;
        case 'aws_lambda_permission':
          add(
            ['lambda', 'get-policy', '--function-name', id(a.function_name)],
            'permission',
            id(a.statement_id),
          );
          break;
        case 'aws_lambda_event_source_mapping':
          add([
            'lambda',
            'get-event-source-mapping',
            '--uuid',
            id(a.uuid ?? a.id),
          ]);
          break;
        case 'aws_dynamodb_table':
          add(['dynamodb', 'describe-table', '--table-name', id(a.name)]);
          break;
        case 'aws_sqs_queue':
          add([
            'sqs',
            'get-queue-url',
            '--queue-name',
            id(a.name),
            '--queue-owner-aws-account-id',
            target.accountId,
          ]);
          break;
        case 'aws_sqs_queue_redrive_allow_policy':
          add(
            [
              'sqs',
              'get-queue-attributes',
              '--queue-url',
              id(a.queue_url),
              '--attribute-names',
              'RedriveAllowPolicy',
            ],
            'redrive',
          );
          break;
        case 'aws_scheduler_schedule_group':
          add(['scheduler', 'get-schedule-group', '--name', id(a.name)]);
          break;
        case 'aws_scheduler_schedule':
          add([
            'scheduler',
            'get-schedule',
            '--name',
            id(a.name),
            '--group-name',
            id(a.group_name),
          ]);
          break;
        case 'aws_cognito_user_pool':
          add([
            'cognito-idp',
            'describe-user-pool',
            '--user-pool-id',
            id(a.id),
          ]);
          break;
        case 'aws_cognito_user_pool_client':
          add([
            'cognito-idp',
            'describe-user-pool-client',
            '--user-pool-id',
            id(a.user_pool_id),
            '--client-id',
            id(a.id),
          ]);
          break;
        case 'aws_cognito_user_group':
          add([
            'cognito-idp',
            'get-group',
            '--user-pool-id',
            id(a.user_pool_id),
            '--group-name',
            id(a.name),
          ]);
          break;
        case 'aws_cognito_user_pool_domain':
          add(
            [
              'cognito-idp',
              'describe-user-pool-domain',
              '--domain',
              id(a.domain),
            ],
            'domain',
          );
          break;
        case 'aws_cloudfront_distribution':
          add(['cloudfront', 'get-distribution', '--id', id(a.id)]);
          break;
        case 'aws_cloudfront_origin_access_control':
          add(['cloudfront', 'get-origin-access-control', '--id', id(a.id)]);
          break;
        case 'aws_cloudfront_cache_policy':
          add(['cloudfront', 'get-cache-policy', '--id', id(a.id)]);
          break;
        case 'aws_cloudfront_response_headers_policy':
          add(['cloudfront', 'get-response-headers-policy', '--id', id(a.id)]);
          break;
        case 'aws_cloudfront_function':
          add([
            'cloudfront',
            'describe-function',
            '--name',
            id(a.name),
            '--stage',
            'DEVELOPMENT',
          ]);
          break;
        default:
          assert.fail('No exact absence check for partial resource');
      }
  }
  for (const { args, kind, value } of checks.values()) {
    const result = await aws(args, { allowMissing: true });
    if (result === undefined) continue;
    if (kind === 'logs')
      assert(
        !result.nextToken &&
          !(result.logGroups ?? []).some((g) => g.logGroupName === value),
        'Partial log group remains',
      );
    else if (kind === 'domain')
      assert(
        !Object.keys(result.DomainDescription ?? {}).length,
        'Partial Cognito domain remains',
      );
    else if (kind === 'permission')
      assert(
        !JSON.parse(result.Policy).Statement.some((s) => s.Sid === value),
        'Partial Lambda permission remains',
      );
    else if (kind === 'redrive')
      assert(
        !result.Attributes?.RedriveAllowPolicy,
        'Partial redrive policy remains',
      );
    else assert.fail('Reviewed partial resource remains after removal');
  }
  return checks.size;
}
