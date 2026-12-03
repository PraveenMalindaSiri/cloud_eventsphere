import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import path from 'node:path';
import ts from 'typescript';
import {
  assertLocalConfig,
  assertLocalOutputs,
  isolatedEnvironment,
  reviewLocalPlan,
  needsTableOwnershipCheck,
} from '../../scripts/local-deploy-safety.mjs';

test('deployment children exclude inherited credentials, Terraform arguments and proxies without mutating the parent', () => {
  const parent = {
    PATH: 'tools',
    AWS_PROFILE: 'private',
    AWS_ROLE_ARN: 'private',
    AWS_WEB_IDENTITY_TOKEN_FILE: 'private',
    AWS_CONTAINER_CREDENTIALS_FULL_URI: 'http://external',
    AWS_SESSION_TOKEN: 'private',
    TF_CLI_ARGS_apply: '-target=other',
    TF_WORKSPACE: 'other',
    TF_CLI_CONFIG_FILE: 'private',
    TF_LOG: 'TRACE',
    HTTPS_PROXY: 'http://external',
  };
  const copy = { ...parent };
  const child = isolatedEnvironment(parent, {
    empty: 'empty',
    cli: 'controlled',
    data: 'local-data',
  });
  assert.deepEqual(parent, copy);
  for (const key of [
    'AWS_PROFILE',
    'AWS_ROLE_ARN',
    'AWS_WEB_IDENTITY_TOKEN_FILE',
    'AWS_CONTAINER_CREDENTIALS_FULL_URI',
    'AWS_SESSION_TOKEN',
    'TF_CLI_ARGS_apply',
    'TF_LOG',
    'HTTPS_PROXY',
  ])
    assert.equal(child[key], undefined);
  assert.equal(child.AWS_ACCESS_KEY_ID, 'test');
  assert.equal(child.TF_WORKSPACE, 'default');
  assert.equal(child.AWS_CONFIG_FILE, 'empty');
});

test('configuration safety rejects a remote endpoint, remote backend and added resources', async () => {
  const files = Object.fromEntries(
    await Promise.all(
      ['main.tf', 'outputs.tf', 'providers.tf', 'versions.tf'].map(
        async (name) => [
          name,
          await readFile(
            new URL(`../../infra/local/${name}`, import.meta.url),
            'utf8',
          ),
        ],
      ),
    ),
  );
  assertLocalConfig(files);
  assert.throws(
    () =>
      assertLocalConfig({
        ...files,
        'providers.tf': files['providers.tf'].replace(
          'http://127.0.0.1:4566',
          'https://lambda.us-east-1.amazonaws.com',
        ),
      }),
    /Non-local/,
  );
  assert.throws(
    () =>
      assertLocalConfig({
        ...files,
        'versions.tf': files['versions.tf'].replace(
          'backend "local"',
          'backend "s3"',
        ),
      }),
    /backend/,
  );
  assert.throws(
    () =>
      assertLocalConfig({
        ...files,
        'main.tf': files['main.tf'] + '\nresource "aws_s3_bucket" "other" {}',
      }),
    /scope/,
  );
});

test('plan review rejects unrelated addresses and creation in destroy plans', () => {
  const provider = 'registry.terraform.io/hashicorp/aws';
  const plan = {
    configuration: { provider_config: { aws: { full_name: provider } } },
    resource_changes: [
      {
        address: 'aws_lambda_function.other',
        provider_name: provider,
        type: 'aws_lambda_function',
        change: { actions: ['delete'] },
      },
    ],
  };
  assert.throws(() => reviewLocalPlan(plan, true), /Out-of-scope/);
  plan.resource_changes[0].address = 'aws_lambda_function.catalogue';
  plan.resource_changes[0].change.actions = ['create'];
  assert.throws(() => reviewLocalPlan(plan, true), /Unexpected action/);
});

test('deployed smoke rejects external and mismatched invocation URLs before requesting them', () => {
  const output = {
    ticketing_lambda_name: 'eventsphere-local-ticketing',
    ticketing_role_name: 'eventsphere-local-ticketing',
    ticketing_log_group_name: '/aws/lambda/eventsphere-local-ticketing',
    publisher_lambda_name: 'eventsphere-local-reservation-publisher',
    publisher_role_name: 'eventsphere-local-reservation-publisher',
    publisher_log_group_name:
      '/aws/lambda/eventsphere-local-reservation-publisher',
    ticket_table_name: 'eventsphere-local-ticket-sets',
    entry_table_name: 'eventsphere-local-ticket-entries',
    scheduler_role_name: 'eventsphere-local-scheduler',
    schedule_name: 'eventsphere-local-publish',
    schedule_group_name: 'eventsphere-local-issuance',
    source_queue_arn:
      'arn:aws:sqs:us-east-1:000000000000:eventsphere-local-reservation-confirmed',
    dlq_arn:
      'arn:aws:sqs:us-east-1:000000000000:eventsphere-local-reservation-confirmed-dlq',
    source_queue_url:
      'http://127.0.0.1:4566/000000000000/eventsphere-local-reservation-confirmed',
    dlq_url:
      'http://127.0.0.1:4566/000000000000/eventsphere-local-reservation-confirmed-dlq',
    ticket_mapping_id: '00000000-0000-4000-8000-000000000001',
    reservation_lambda_name: 'eventsphere-local-reservation',
    reservation_role_name: 'eventsphere-local-reservation',
    reservation_log_group_name: '/aws/lambda/eventsphere-local-reservation',
    capacity_table_name: 'eventsphere-local-reservation-capacity',
    reservation_table_name: 'eventsphere-local-reservations',
    reservation_health_url:
      'http://127.0.0.1:4566/_aws/execute-api/abc123/local/api/v1/reservation/health',
    api_id: 'abc123',
    lambda_name: 'eventsphere-local-catalogue',
    lambda_runtime: 'nodejs24.x',
    role_name: 'eventsphere-local-catalogue',
    log_group_name: '/aws/lambda/eventsphere-local-catalogue',
    table_name: 'eventsphere-local-catalogue-events',
    index_name: 'published-by-start',
    owner_index_name: 'organiser-by-start',
    gateway_base_url: 'http://127.0.0.1:4566/_aws/execute-api/abc123/local',
    health_url:
      'http://127.0.0.1:4566/_aws/execute-api/abc123/local/api/v1/catalogue/health',
  };
  assertLocalOutputs(output);
  for (const health_url of [
    'https://abc123.execute-api.us-east-1.amazonaws.com/local/api/v1/catalogue/health',
    output.health_url.replace('abc123', 'other'),
    output.health_url + '?redirect=external',
  ])
    assert.throws(
      () => assertLocalOutputs({ ...output, health_url }),
      /Unsafe/,
    );
});

test('table conflict checks remain required when earlier Catalogue resources already exist', () => {
  const plan = {
    prior_state: {
      values: {
        root_module: {
          resources: [{ address: 'aws_lambda_function.catalogue' }],
        },
      },
    },
  };
  assert.equal(needsTableOwnershipCheck(plan), true);
  plan.prior_state.values.root_module.resources.push({
    address: 'aws_dynamodb_table.catalogue_events',
  });
  assert.equal(needsTableOwnershipCheck(plan), false);
});

test('plan review distinguishes both scoped inline policies and refuses replacement during extension', () => {
  const provider = 'registry.terraform.io/hashicorp/aws';
  const plan = {
    configuration: { provider_config: { aws: { full_name: provider } } },
    resource_changes: ['catalogue_logs', 'catalogue_reads'].map((name) => ({
      address: `aws_iam_role_policy.${name}`,
      type: 'aws_iam_role_policy',
      name,
      provider_name: provider,
      change: {
        actions: ['create'],
        after: {
          name:
            name === 'catalogue_logs'
              ? 'catalogue-logs'
              : 'catalogue-event-reads',
        },
      },
    })),
  };
  assert.equal(reviewLocalPlan(plan).length, 2);
  plan.resource_changes[1].change.after.name = 'catalogue-logs';
  assert.throws(() => reviewLocalPlan(plan), /name outside/);
  plan.resource_changes[1].change.after.name = 'catalogue-event-reads';
  plan.resource_changes[0].change.actions = ['delete', 'create'];
  assert.throws(() => reviewLocalPlan(plan), /Unexpected action/);
});

test('each backend compiler resolves installed Node 24 declarations while root tooling retains Node 26', async () => {
  for (const service of ['catalogue', 'reservation', 'ticketing']) {
    const dir = path.resolve('services', service);
    const config = ts.readConfigFile(
      path.join(dir, 'tsconfig.json'),
      ts.sys.readFile,
    );
    const parsed = ts.parseJsonConfigFileContent(
      config.config,
      ts.sys,
      dir,
      undefined,
      path.join(dir, 'tsconfig.json'),
    );
    const resolved = ts.resolveTypeReferenceDirective(
      'node',
      path.join(dir, 'src/app.ts'),
      parsed.options,
      ts.sys,
    ).resolvedTypeReferenceDirective;
    assert(resolved, `${service} Node declarations not resolved`);
    const manifest = JSON.parse(
      await readFile(
        path.join(path.dirname(resolved.resolvedFileName), 'package.json'),
        'utf8',
      ),
    );
    assert.equal(
      manifest.version.split('.')[0],
      '24',
      `${service} resolved wrong Node APIs`,
    );
  }
  const root = JSON.parse(
    await readFile('node_modules/@types/node/package.json', 'utf8'),
  );
  assert.equal(root.version.split('.')[0], '26');
});

test('only the same API deployment snapshot may use create-before-destroy replacement', () => {
  const resource = {
    address: 'aws_api_gateway_deployment.catalogue',
    provider_name: 'registry.terraform.io/hashicorp/aws',
    type: 'aws_api_gateway_deployment',
    name: 'catalogue',
    change: {
      actions: ['create', 'delete'],
      before: { rest_api_id: 'owned123' },
      after: { rest_api_id: 'owned123' },
    },
  };
  const plan = {
    configuration: {
      provider_config: {
        aws: { full_name: 'registry.terraform.io/hashicorp/aws' },
      },
    },
    resource_changes: [resource],
  };
  assert.equal(reviewLocalPlan(plan).length, 1);
  resource.change.after.rest_api_id = 'other';
  assert.throws(() => reviewLocalPlan(plan), /another API/);
  resource.change.after.rest_api_id = 'owned123';
  resource.address = 'aws_lambda_function.reservation';
  resource.type = 'aws_lambda_function';
  assert.throws(() => reviewLocalPlan(plan), /Unexpected action/);
});

test('Reservation table ownership is checked even with existing Catalogue table state', () => {
  const plan = {
    prior_state: {
      values: {
        root_module: {
          resources: [{ address: 'aws_dynamodb_table.catalogue_events' }],
        },
      },
    },
  };
  assert.equal(needsTableOwnershipCheck(plan), false);
  for (const address of [
    'aws_dynamodb_table.reservation_capacity',
    'aws_dynamodb_table.reservations',
  ])
    assert.equal(needsTableOwnershipCheck(plan, address), true);
});
