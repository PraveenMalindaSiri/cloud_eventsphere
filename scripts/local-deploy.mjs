import {
  rejectLocalIssuanceConflicts,
  runLocalPublisher,
  verifyLocalIssuanceGone,
} from './issuance-local.mjs';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import {
  mkdir,
  readFile,
  readdir,
  realpath,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { localEndpoint, localRequest } from './localstack-client.mjs';
import {
  assertLocalConfig,
  assertContainerInfo,
  assertLocalOutputs,
  catalogueTableName,
  reservationName,
  capacityTableName,
  reservationTableName,
  endpoint,
  isolatedEnvironment,
  localContainer,
  needsTableOwnershipCheck,
  reviewLocalPlan,
  stackName,
} from './local-deploy-safety.mjs';
import { smokeDeployed, verifyDestroyed } from './smoke-deployed.mjs';
import { smokeEvents } from './smoke-events.mjs';
import { smokeReservation } from './smoke-reservation.mjs';
import { pauseLocalSchedule } from './local-issuance-controls.mjs';
import { smokeTicketing } from './smoke-ticketing.mjs';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const terraformRoot = path.join(root, 'infra/local');
const scratch = path.join(root, '.local/terraform');
const artifact = path.join(root, 'services/catalogue/dist/lambda/function.zip');
const reservationArtifact = path.join(
  root,
  'services/reservation/dist/lambda/function.zip',
);
const command = process.argv[2];
assert(
  process.argv.length === (command?.startsWith('publication:') ? 4 : 3) &&
    [
      'init',
      'fmt',
      'validate',
      'plan',
      'apply',
      'publisher:run',
      'publication:inspect',
      'publication:requeue',
      'test:ticketing',
      'test:entry',
      'test:management',
      'destroy-plan',
      'destroy',
      'output',
      'smoke',
      'seed',
      'seed:reservation',
      'test:reservation',
      'smoke:reservation',
      'smoke:ticketing',
      'dev:reservation',
      'smoke:events',
      'smoke:proxy',
      'dev:web',
      'dev:catalogue',
    ].includes(command),
  'Use local:infra -- init|fmt|validate|plan|apply|destroy-plan|destroy|output|smoke|seed|seed:reservation|test:reservation|test:ticketing|test:entry|smoke:events|smoke:reservation|smoke:proxy|dev:web|dev:catalogue|dev:reservation',
);
await mkdir(scratch, { recursive: true });
for (const directory of [terraformRoot, scratch])
  assert(
    (await realpath(directory)).startsWith(root + path.sep),
    'Infrastructure paths must remain within this repository',
  );
const paths = {
  empty: path.join(scratch, 'empty-config'),
  cli: path.join(scratch, 'terraform.rc'),
  data: path.join(terraformRoot, '.terraform'),
};
await writeFile(paths.empty, '');
await writeFile(
  paths.cli,
  'disable_checkpoint = true\nprovider_installation {\n  direct {}\n}\n',
);
const env = isolatedEnvironment(process.env, paths);
const execute = promisify(execFile);
async function terraform(args, print = true) {
  const { stdout, stderr } = await execute(
    'terraform',
    [`-chdir=${terraformRoot}`, ...args],
    {
      cwd: root,
      env,
      windowsHide: true,
      timeout: 600000,
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  if (print && stdout.trim()) console.log(stdout.trim());
  if (stderr.trim()) console.error(stderr.trim());
  return stdout;
}
async function configuration() {
  const names = await readdir(terraformRoot);
  assert(
    !names.some((name) => /\.tfvars(?:\.json)?$/.test(name)),
    'Private/auto variable files cannot override this fixed local root',
  );
  const files = Object.fromEntries(
    await Promise.all(
      names
        .filter((name) => /\.tf(?:\.json)?$/.test(name))
        .map(async (name) => [
          name,
          await readFile(path.join(terraformRoot, name), 'utf8'),
        ]),
    ),
  );
  assertLocalConfig(files);
  return files;
}
async function fingerprint() {
  const hash = createHash('sha256');
  for (const [name, contents] of Object.entries(await configuration()).sort())
    hash.update(name).update(contents);
  hash.update(await readFile(path.join(terraformRoot, '.terraform.lock.hcl')));
  hash.update(await readFile(artifact));
  hash.update(await readFile(reservationArtifact));
  hash.update(
    await readFile(
      path.join(root, 'services/reservation/dist/publisher/function.zip'),
    ),
  );
  hash.update(
    await readFile(
      path.join(root, 'services/ticketing/dist/lambda/function.zip'),
    ),
  );
  return hash.digest('hex');
}
async function ready() {
  const template =
    '{"state":{{json .State.Status}},"mountDestinations":[{{range $i,$m := .Mounts}}{{if $i}},{{end}}{{json $m.Destination}}{{end}}],"bindings":{{json .NetworkSettings.Ports}}}';
  const info = JSON.parse(
    (
      await execute(
        'docker',
        ['inspect', localContainer, '--format', template],
        { env, windowsHide: true, timeout: 5000 },
      )
    ).stdout,
  );
  assertContainerInfo(info);
  const health = JSON.parse(
    await localRequest(localEndpoint(endpoint), {
      path: '/_localstack/health',
    }),
  );
  assert(
    health.services && typeof health.version === 'string',
    'LocalStack gateway did not return health JSON',
  );
  console.log(
    `LocalStack ${health.version}; fixed local endpoint ${endpoint}; default local state ${path.join(terraformRoot, 'terraform.tfstate')}`,
  );
}
async function outputs() {
  const values = JSON.parse(await terraform(['output', '-json'], false));
  return assertLocalOutputs(
    Object.fromEntries(
      Object.entries(values).map(([key, value]) => [key, value.value]),
    ),
  );
}
async function rejectUnownedConflicts(plan) {
  await rejectLocalIssuanceConflicts(plan);
  for (const [address, tableName] of [
    ['aws_dynamodb_table.catalogue_events', catalogueTableName],
    ['aws_dynamodb_table.reservation_capacity', capacityTableName],
    ['aws_dynamodb_table.reservations', reservationTableName],
  ])
    if (needsTableOwnershipCheck(plan, address)) {
      const table = await localRequest(localEndpoint(endpoint), {
        service: 'dynamodb',
        method: 'POST',
        target: 'DynamoDB_20120810.DescribeTable',
        body: JSON.stringify({ TableName: tableName }),
        rawResponse: true,
        allowResourceNotFound: true,
      });
      assert.notEqual(
        table.status,
        200,
        'Table name exists without ownership in this state; investigate before applying',
      );
    }
  const owned = new Set(
    (plan.prior_state?.values?.root_module?.resources ?? []).map(
      (resource) => resource.address,
    ),
  );
  for (const [address, options] of [
    [
      'aws_lambda_function.reservation',
      { service: 'lambda', path: `/2015-03-31/functions/${reservationName}` },
    ],
    [
      'aws_iam_role.reservation',
      {
        service: 'iam',
        method: 'POST',
        body: `Action=GetRole&Version=2010-05-08&RoleName=${reservationName}`,
        contentType: 'application/x-www-form-urlencoded',
      },
    ],
  ])
    if (!owned.has(address)) {
      const result = await localRequest(localEndpoint(endpoint), {
        ...options,
        rawResponse: true,
        allowNotFound: true,
      });
      assert.equal(
        result.status,
        404,
        'Unowned Reservation name conflict; investigate',
      );
    }
  if (!owned.has('aws_cloudwatch_log_group.reservation')) {
    const logs = JSON.parse(
      await localRequest(localEndpoint(endpoint), {
        service: 'logs',
        method: 'POST',
        target: 'Logs_20140328.DescribeLogGroups',
        body: JSON.stringify({
          logGroupNamePrefix: `/aws/lambda/${reservationName}`,
          limit: 5,
        }),
      }),
    );
    assert(
      Array.isArray(logs.logGroups) &&
        !logs.logGroups.some(
          (group) => group.logGroupName === `/aws/lambda/${reservationName}`,
        ),
      'Unowned Reservation log group',
    );
  }
  if ((plan.prior_state?.values?.root_module?.resources ?? []).length) return;
  for (const options of [
    { service: 'lambda', path: `/2015-03-31/functions/${stackName}` },
    {
      service: 'iam',
      method: 'POST',
      body: `Action=GetRole&Version=2010-05-08&RoleName=${stackName}`,
      contentType: 'application/x-www-form-urlencoded',
    },
  ]) {
    const result = await localRequest(localEndpoint(endpoint), {
      ...options,
      rawResponse: true,
      allowNotFound: true,
    });
    assert.equal(
      result.status,
      404,
      'A named resource exists without ownership in this Terraform state; investigate before applying',
    );
  }
  const apis = JSON.parse(
    await localRequest(localEndpoint(endpoint), {
      service: 'apigateway',
      path: '/restapis?limit=500',
    }),
  );
  assert(
    !apis.position,
    'REST API ownership listing needs pagination; inspect before proceeding',
  );
  assert(Array.isArray(apis.item), 'Unexpected REST API ownership response');
  assert(
    !apis.item.some((api) => api.name === stackName),
    'Unowned REST API name conflict',
  );
  const logs = JSON.parse(
    await localRequest(localEndpoint(endpoint), {
      service: 'logs',
      method: 'POST',
      target: 'Logs_20140328.DescribeLogGroups',
      body: JSON.stringify({
        logGroupNamePrefix: `/aws/lambda/${stackName}`,
        limit: 5,
      }),
    }),
  );
  assert(
    Array.isArray(logs.logGroups),
    'Unexpected log group ownership response',
  );
  assert(
    !logs.logGroups.some(
      (group) => group.logGroupName === `/aws/lambda/${stackName}`,
    ),
    'Unowned log group conflict',
  );
}

try {
  await configuration();
  if (command === 'fmt') await terraform(['fmt', '-check', '-diff']);
  else if (command === 'init')
    await terraform(['init', '-input=false', '-no-color']);
  else if (command === 'validate') await terraform(['validate', '-no-color']);
  else if (command === 'publisher:run') {
    await ready();
    console.log(JSON.stringify(await runLocalPublisher(await outputs())));
  } else if (command.startsWith('publication:')) {
    assert(
      /^res_[a-f0-9]{64}$/.test(process.argv[3]),
      'Invalid exact reservation ID',
    );
    await ready();
    const out = await outputs();
    const result = await execute(
      process.execPath,
      [
        path.join(root, 'services/reservation/dist/publication.cjs'),
        command.split(':')[1],
        process.argv[3],
      ],
      {
        cwd: root,
        env: {
          ...env,
          DYNAMODB_ENDPOINT: endpoint,
          RESERVATION_CAPACITY_TABLE: out.capacity_table_name,
          RESERVATION_TABLE_NAME: out.reservation_table_name,
        },
        windowsHide: true,
        timeout: 10000,
      },
    );
    console.log(result.stdout.trim());
  } else if (
    ['test:ticketing', 'test:entry', 'test:management'].includes(command)
  ) {
    await ready();
    const out = await outputs();
    const restore =
      command === 'test:management'
        ? await pauseLocalSchedule(out)
        : async () => {};
    try {
      const r = await execute(
        process.execPath,
        [
          '--import',
          'tsx',
          '--test',
          command === 'test:management'
            ? 'tests/integration/management-local.test.mjs'
            : command === 'test:entry'
              ? 'tests/integration/entry-local.test.mjs'
              : 'tests/integration/ticketing-local.test.mjs',
        ],
        {
          cwd: root,
          env: {
            ...env,
            DYNAMODB_ENDPOINT: endpoint,
            CATALOGUE_TABLE_NAME: out.table_name,
            RESERVATION_CAPACITY_TABLE: out.capacity_table_name,
            RESERVATION_TABLE_NAME: out.reservation_table_name,
            CATALOGUE_GATEWAY_BASE_URL: out.gateway_base_url,
            TICKETING_TABLE_NAME: out.ticket_table_name,
            TICKETING_ENTRY_TABLE_NAME: out.entry_table_name,
            RESERVATION_QUEUE_URL:
              'http://127.0.0.1:4566/000000000000/eventsphere-local-reservation-confirmed',
            SQS_ENDPOINT: endpoint,
            RESERVATION_QUEUE_ARN: out.source_queue_arn,
            TICKETING_MAPPING_ID: out.ticket_mapping_id,
            TICKETING_SCHEDULE_NAME: out.schedule_name,
            TICKETING_SCHEDULE_GROUP: out.schedule_group_name,
            TICKETING_LOCAL_TEST: '1',
            ORGANISER_LOCAL_TEST: command === 'test:management' ? '1' : '',
          },
          windowsHide: true,
          timeout: 360000,
          maxBuffer: 1048576,
        },
      );
      console.log(r.stdout.trim());
    } finally {
      await restore();
    }
  } else if (command === 'output')
    console.log(JSON.stringify(await outputs(), null, 2));
  else if (['seed', 'seed:reservation', 'test:reservation'].includes(command)) {
    await ready();
    const output = await outputs();
    const restore =
      command === 'test:reservation'
        ? await pauseLocalSchedule(output)
        : async () => {};
    try {
      const result = await execute(
        process.execPath,
        command === 'test:reservation'
          ? [
              '--import',
              'tsx',
              '--test',
              'tests/integration/reservation-local.test.mjs',
            ]
          : [
              path.join(
                root,
                command === 'seed'
                  ? 'services/catalogue/dist/seed.cjs'
                  : 'services/reservation/dist/seed.cjs',
              ),
            ],
        {
          cwd: root,
          env: {
            ...env,
            CATALOGUE_TABLE_NAME: output.table_name,
            DYNAMODB_ENDPOINT: endpoint,
            RESERVATION_CAPACITY_TABLE: output.capacity_table_name,
            RESERVATION_TABLE_NAME: output.reservation_table_name,
            CATALOGUE_GATEWAY_BASE_URL: output.gateway_base_url,
            RESERVATION_LOCAL_TEST: command === 'test:reservation' ? '1' : '',
          },
          windowsHide: true,
          timeout: command === 'test:reservation' ? 120000 : 60000,
          maxBuffer: 1024 * 1024,
        },
      );
      console.log(result.stdout.trim());
    } finally {
      await restore();
    }
  } else if (command === 'smoke:ticketing') {
    await ready();
    await smokeTicketing(await outputs());
  } else if (command === 'smoke:reservation') {
    await ready();
    await smokeReservation(await outputs());
  } else if (command === 'smoke:events' || command === 'smoke:proxy') {
    await ready();
    const result = await smokeEvents(
      await outputs(),
      command === 'smoke:proxy',
    );
    if (command === 'smoke:proxy')
      await smokeReservation(await outputs(), true);
    await writeFile(
      path.join(
        scratch,
        command === 'smoke:proxy' ? 'proxy-smoke.json' : 'events-smoke.json',
      ),
      JSON.stringify(result, null, 2) + '\n',
    );
  } else if (
    ['dev:web', 'dev:catalogue', 'dev:reservation'].includes(command)
  ) {
    await ready();
    const output = await outputs();
    const web = command === 'dev:web';
    const vite = web
      ? path.join(
          path.dirname(
            createRequire(
              new URL('../apps/web/package.json', import.meta.url),
            ).resolve('vite/package.json'),
          ),
          'bin/vite.js',
        )
      : '';
    const child = spawn(
      process.execPath,
      web
        ? [vite, '--host', '127.0.0.1', '--port', '5173', '--strictPort']
        : [
            path.join(
              root,
              command === 'dev:reservation'
                ? 'services/reservation/dist/server.cjs'
                : 'services/catalogue/dist/server.cjs',
            ),
          ],
      {
        cwd: web ? path.join(root, 'apps/web') : root,
        env: {
          ...env,
          ...(web
            ? {
                CATALOGUE_PROXY_TARGET: output.gateway_base_url,
                RESERVATION_PROXY_TARGET: output.gateway_base_url,
                VITE_HEALTH_SERVICES: 'catalogue,reservation',
                VITE_CATALOGUE_ONLY_HEALTH: 'true',
                VITE_DEPLOYMENT_ENV: 'local',
                VITE_RESERVATION_HEALTH: 'true',
              }
            : {
                CATALOGUE_TABLE_NAME: output.table_name,
                DYNAMODB_ENDPOINT: endpoint,
                RESERVATION_CAPACITY_TABLE: output.capacity_table_name,
                RESERVATION_TABLE_NAME: output.reservation_table_name,
                CATALOGUE_GATEWAY_BASE_URL: output.gateway_base_url,
                HOST: '127.0.0.1',
                PORT: command === 'dev:reservation' ? '3002' : '3001',
              }),
        },
        stdio: 'inherit',
        windowsHide: true,
      },
    );
    const stop = () => child.kill('SIGTERM');
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    const code = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', resolve);
    });
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    process.exitCode = typeof code === 'number' ? code : 0;
  } else if (command === 'smoke') {
    await ready();
    const output = await outputs();
    const evidence = await smokeDeployed(output);
    await writeFile(
      path.join(scratch, 'smoke.json'),
      JSON.stringify({ output, evidence }, null, 2) + '\n',
    );
  } else {
    await ready();
    const destroy = command.startsWith('destroy');
    const planFile = path.join(
      scratch,
      destroy ? 'destroy.tfplan' : 'apply.tfplan',
    );
    const manifest = `${planFile}.json`;
    if (command === 'plan' || command === 'destroy-plan') {
      const before = destroy ? await outputs() : null;
      await terraform([
        'plan',
        ...(destroy ? ['-destroy'] : []),
        '-input=false',
        '-no-color',
        '-lock-timeout=10s',
        '-out',
        planFile,
      ]);
      const plan = JSON.parse(
        await terraform(['show', '-json', planFile], false),
      );
      const summary = reviewLocalPlan(plan, destroy);
      if (!destroy) await rejectUnownedConflicts(plan);
      console.log(
        'Reviewed local resource actions:',
        JSON.stringify(summary, null, 2),
      );
      await writeFile(
        manifest,
        JSON.stringify(
          {
            destroy,
            fingerprint: await fingerprint(),
            planSha256: createHash('sha256')
              .update(await readFile(planFile))
              .digest('hex'),
            before,
            summary,
          },
          null,
          2,
        ) + '\n',
      );
    } else {
      const reviewed = JSON.parse(await readFile(manifest, 'utf8'));
      assert.equal(reviewed.destroy, destroy);
      assert.equal(
        reviewed.fingerprint,
        await fingerprint(),
        'Configuration/artifact changed; generate and review a new plan',
      );
      assert.equal(
        reviewed.planSha256,
        createHash('sha256')
          .update(await readFile(planFile))
          .digest('hex'),
        'Saved plan changed; review it again',
      );
      const plan = JSON.parse(
        await terraform(['show', '-json', planFile], false),
      );
      console.log(
        'Applying reviewed local resource actions:',
        JSON.stringify(reviewLocalPlan(plan, destroy), null, 2),
      );
      if (!destroy) await rejectUnownedConflicts(plan);
      await terraform([
        'apply',
        '-input=false',
        '-no-color',
        '-lock-timeout=10s',
        planFile,
      ]);
      if (destroy) {
        await verifyDestroyed(reviewed.before);
        await verifyLocalIssuanceGone(reviewed.before);
        const state = JSON.parse(await terraform(['show', '-json'], false));
        assert(
          !(state.values?.root_module?.resources ?? []).length,
          'Local state still contains resources',
        );
        await writeFile(
          path.join(scratch, 'destroy-verification.json'),
          JSON.stringify(
            { verifiedAbsent: reviewed.before, at: new Date().toISOString() },
            null,
            2,
          ) + '\n',
        );
      } else console.log(JSON.stringify(await outputs(), null, 2));
    }
  }
} catch (error) {
  console.error(error.stdout?.trim() || '');
  console.error(error.stderr?.trim() || error.message);
  process.exitCode = 1;
}
