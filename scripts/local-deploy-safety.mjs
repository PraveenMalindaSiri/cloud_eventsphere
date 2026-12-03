import {
  issuanceAddresses,
  issuanceName,
  assertIssuanceOutputs,
} from './issuance-safety.mjs';
import assert from 'node:assert/strict';

export const endpoint = 'http://127.0.0.1:4566';
export const localContainer = 'localstack-aws';
export const externalPortStart = 4510;
export const stackName = 'eventsphere-local-catalogue';
export const catalogueTableName = 'eventsphere-local-catalogue-events';
export const catalogueIndexName = 'published-by-start';
export const reservationName = 'eventsphere-local-reservation';
export const capacityTableName = 'eventsphere-local-reservation-capacity';
export const reservationTableName = 'eventsphere-local-reservations';

export function assertContainerInfo(info) {
  assert.equal(info.state, 'running', `Expected running ${localContainer}`);
  assert(
    info.mountDestinations.includes('/var/run/docker.sock'),
    'Docker socket mount required',
  );
  for (const port of [
    4566,
    ...Array.from({ length: 50 }, (_, index) => externalPortStart + index),
  ])
    assert(
      info.bindings[`${port}/tcp`]?.some(
        (binding) =>
          binding.HostIp === '127.0.0.1' && binding.HostPort === String(port),
      ),
      `Expected existing loopback binding ${port}; do not recreate the emulator`,
    );
}
export const addresses = new Set([
  ...issuanceAddresses,
  'aws_cloudwatch_log_group.reservation',
  'aws_iam_role.reservation',
  'aws_iam_role_policy.reservation_logs',
  'aws_iam_role_policy.reservation_reads',
  'aws_lambda_function.reservation',
  'aws_lambda_permission.reservation',
  'aws_dynamodb_table.reservation_capacity',
  'aws_dynamodb_table.reservations',
  'aws_api_gateway_resource.reservation',
  'aws_api_gateway_resource.reservation_proxy',
  'aws_api_gateway_method.reservation',
  'aws_api_gateway_integration.reservation',
  'aws_cloudwatch_log_group.catalogue',
  'aws_iam_role.catalogue',
  'aws_iam_role_policy.catalogue_logs',
  'aws_iam_role_policy.catalogue_reads',
  'aws_dynamodb_table.catalogue_events',
  'aws_lambda_function.catalogue',
  'aws_lambda_permission.gateway',
  'aws_api_gateway_rest_api.catalogue',
  'aws_api_gateway_resource.api',
  'aws_api_gateway_resource.v1',
  'aws_api_gateway_resource.catalogue',
  'aws_api_gateway_resource.proxy',
  'aws_api_gateway_method.proxy',
  'aws_api_gateway_integration.proxy',
  'aws_api_gateway_deployment.catalogue',
  'aws_api_gateway_stage.local',
]);

export function isolatedEnvironment(parent, paths) {
  const env = Object.fromEntries(
    Object.entries(parent).filter(
      ([key]) =>
        !/^(SQS_|TICKETING_|VITE_|DEPLOYMENT_|COGNITO_|CATALOGUE_|RESERVATION_|DYNAMODB_|NODE_OPTIONS$|NODE_USE_ENV_PROXY$|AWS_|AMAZON_|BOTO|TF_|TERRAFORM_CONFIG|HTTP_PROXY$|HTTPS_PROXY$|ALL_PROXY$|NO_PROXY$)/i.test(
          key,
        ),
    ),
  );
  return Object.assign(env, {
    DEPLOYMENT_ENV: 'local',
    AWS_ACCESS_KEY_ID: 'test',
    AWS_SECRET_ACCESS_KEY: 'test',
    AWS_REGION: 'us-east-1',
    AWS_DEFAULT_REGION: 'us-east-1',
    AWS_EC2_METADATA_DISABLED: 'true',
    AWS_CONFIG_FILE: paths.empty,
    AWS_SHARED_CREDENTIALS_FILE: paths.empty,
    BOTO_CONFIG: paths.empty,
    AWS_MAX_ATTEMPTS: '1',
    AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: 'true',
    AWS_ENDPOINT_URL: endpoint,
    AWS_PAGER: '',
    TF_CLI_CONFIG_FILE: paths.cli,
    TF_DATA_DIR: paths.data,
    TF_WORKSPACE: 'default',
    TF_INPUT: '0',
    TF_IN_AUTOMATION: '1',
    CHECKPOINT_DISABLE: '1',
    NO_PROXY: '127.0.0.1,localhost,::1,.localhost.localstack.cloud',
    no_proxy: '127.0.0.1,localhost,::1,.localhost.localstack.cloud',
  });
}

export function assertLocalConfig(files) {
  assert.deepEqual(Object.keys(files).sort(), [
    'main.tf',
    'outputs.tf',
    'providers.tf',
    'versions.tf',
  ]);
  const all = Object.values(files).join('\n');
  assert(
    !/^\s*(?:module|data|variable|provisioner)\s+"/m.test(all),
    'Unexpected infrastructure/configuration extension',
  );
  assert(
    !all.includes('local-exec') && !all.includes('remote-exec'),
    'Provisioners are forbidden',
  );
  assert.equal((all.match(/provider\s+"aws"\s*\{/g) ?? []).length, 1);
  const provider = files['providers.tf'];
  for (const [key, value] of Object.entries({
    region: 'us-east-1',
    access_key: 'test',
    secret_key: 'test',
  }))
    assert(
      new RegExp(`\\b${key}\\s*=\\s*"${value}"`).test(provider),
      `Unsafe provider ${key}`,
    );
  for (const key of [
    'skip_credentials_validation',
    'skip_metadata_api_check',
    'skip_requesting_account_id',
    'skip_region_validation',
  ])
    assert(
      new RegExp(`\\b${key}\\s*=\\s*true`).test(provider),
      `Missing local provider guard ${key}`,
    );
  const block = /endpoints\s*\{([^}]+)\}/.exec(provider)?.[1] ?? '';
  const entries = [...block.matchAll(/(\w+)\s*=\s*"([^"]+)"/g)];
  assert.deepEqual(entries.map((entry) => entry[1]).sort(), [
    'apigateway',
    'cloudwatchlogs',
    'dynamodb',
    'iam',
    'lambda',
    'scheduler',
    'sqs',
    'sts',
  ]);
  assert(
    entries.every((entry) => entry[2] === endpoint),
    'Non-local provider endpoint',
  );
  assert.equal((all.match(/backend\s+"/g) ?? []).length, 1);
  assert(
    /backend\s+"local"\s*\{\s*path\s*=\s*"terraform.tfstate"\s*\}/.test(
      files['versions.tf'],
    ),
    'Unsafe backend',
  );
  const resources = [...all.matchAll(/resource\s+"([^"]+)"\s+"([^"]+)"/g)].map(
    (match) => `${match[1]}.${match[2]}`,
  );
  assert.deepEqual(
    resources.sort(),
    [...addresses].sort(),
    'Unexpected resource scope',
  );
}

export function reviewLocalPlan(plan, destroy = false) {
  assert(
    plan.configuration?.provider_config?.aws?.full_name ===
      'registry.terraform.io/hashicorp/aws',
    'Unexpected plan provider',
  );
  for (const tree of [
    plan.planned_values?.root_module,
    plan.prior_state?.values?.root_module,
  ]) {
    assert(!tree?.child_modules?.length, 'Child module state is outside scope');
    for (const resource of tree?.resources ?? [])
      assert(
        addresses.has(resource.address),
        `Out-of-scope state: ${resource.address}`,
      );
  }
  const changes = plan.resource_changes ?? [];
  for (const resource of changes) {
    assert(
      addresses.has(resource.address),
      `Out-of-scope plan: ${resource.address}`,
    );
    assert.equal(resource.provider_name, 'registry.terraform.io/hashicorp/aws');
    const snapshotReplacement =
      !destroy &&
      resource.address === 'aws_api_gateway_deployment.catalogue' &&
      resource.change.actions.join() === 'create,delete';
    if (snapshotReplacement) {
      assert(
        typeof resource.change.before?.rest_api_id === 'string',
        'Replacement needs an owned prior snapshot',
      );
      assert.equal(
        resource.change.after?.rest_api_id,
        resource.change.before.rest_api_id,
        'Snapshot cannot move to another API',
      );
    }
    assert(
      snapshotReplacement ||
        resource.change.actions.every((action) =>
          (destroy
            ? ['no-op', 'delete']
            : ['no-op', 'create', 'update']
          ).includes(action),
        ),
      'Unexpected action',
    );
    for (const value of [resource.change.before, resource.change.after]) {
      if (!value) continue;
      const serviceName =
        resource.name === 'reservation' ? reservationName : stackName;
      const expected =
        issuanceName(resource.type, resource.name, 'eventsphere-local') ??
        {
          aws_lambda_function: ['function_name', serviceName],
          aws_iam_role: ['name', serviceName],
          aws_iam_role_policy: [
            'name',
            {
              catalogue_logs: 'catalogue-logs',
              catalogue_reads: 'catalogue-event-reads',
              reservation_logs: 'reservation-logs',
              reservation_reads: 'reservation-capacity-reads',
            }[resource.name],
          ],
          aws_dynamodb_table: [
            'name',
            {
              catalogue_events: catalogueTableName,
              reservation_capacity: capacityTableName,
              reservations: reservationTableName,
            }[resource.name],
          ],
          aws_cloudwatch_log_group: ['name', `/aws/lambda/${serviceName}`],
          aws_api_gateway_rest_api: ['name', stackName],
        }[resource.type];
      if (expected)
        assert.equal(
          value[expected[0]],
          expected[1],
          'Resource name outside local stack',
        );
    }
  }
  return changes.map((resource) => ({
    address: resource.address,
    actions: resource.change.actions,
  }));
}

export function needsTableOwnershipCheck(
  plan,
  address = 'aws_dynamodb_table.catalogue_events',
) {
  return !(plan.prior_state?.values?.root_module?.resources ?? []).some(
    (resource) => resource.address === address,
  );
}

export function assertLocalOutputs(outputs) {
  assert.equal(outputs.owner_index_name, 'organiser-by-start');
  assert.equal(outputs.reservation_lambda_name, reservationName);
  assert.equal(outputs.reservation_role_name, reservationName);
  assert.equal(
    outputs.reservation_log_group_name,
    `/aws/lambda/${reservationName}`,
  );
  assert.equal(outputs.capacity_table_name, capacityTableName);
  assert.equal(outputs.reservation_table_name, reservationTableName);
  assert.equal(outputs.lambda_name, stackName);
  assert.equal(outputs.role_name, stackName);
  assert.equal(outputs.log_group_name, `/aws/lambda/${stackName}`);
  assert.equal(outputs.lambda_runtime, 'nodejs24.x');
  assert.equal(outputs.table_name, catalogueTableName);
  assert.equal(outputs.index_name, catalogueIndexName);
  assert(/^[a-z0-9]+$/.test(outputs.api_id), 'Unexpected REST API ID');
  assert.equal(
    outputs.health_url,
    `${endpoint}/_aws/execute-api/${outputs.api_id}/local/api/v1/catalogue/health`,
    'Unsafe invocation URL',
  );
  assert.equal(
    outputs.gateway_base_url,
    `${endpoint}/_aws/execute-api/${outputs.api_id}/local`,
    'Unsafe gateway base URL',
  );
  assert.equal(
    outputs.reservation_health_url,
    `${outputs.gateway_base_url}/api/v1/reservation/health`,
    'Unsafe Reservation URL',
  );
  assertIssuanceOutputs(outputs, {
    prefix: 'eventsphere-local',
    region: 'us-east-1',
    account: '000000000000',
    local: true,
  });
  return outputs;
}
