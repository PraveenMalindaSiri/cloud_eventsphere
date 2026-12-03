import { pilotUsers, validatePilotPasswords } from './aws-user-input.mjs';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import {
  readFile,
  writeFile,
  mkdir,
  readdir,
  realpath,
  stat,
  unlink,
} from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  targetConfig,
  awsEnvironment,
  projectProfile,
  assertAccount,
  assertAwsConfig,
  reviewAwsPlan,
  assertAwsOutputs,
  assertApproval,
} from './aws-safety.mjs';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url))),
  directory = path.join(root, '.local/aws'),
  infra = path.join(root, 'infra/aws'),
  execute = promisify(execFile),
  command = process.argv[2];
assert(
  process.argv.length === (command?.startsWith('publication:') ? 4 : 3) &&
    [
      'init',
      'fmt',
      'graph',
      'validate',
      'plan',
      'apply',
      'publisher:run',
      'publication:inspect',
      'publication:requeue',
      'outputs',
      'seed',
      'users',
      'web',
      'destroy-plan',
      'destroy',
    ].includes(command),
  'Use aws:infra -- init|fmt|validate|graph|plan|apply|outputs|seed|users|web|destroy-plan|destroy',
);
async function inside(file) {
  const actual = await realpath(file);
  assert(actual.startsWith(root + path.sep), 'AWS path leaves this project');
  return actual;
}
async function jsonFile(file) {
  try {
    return JSON.parse(await readFile(await inside(file), 'utf8'));
  } catch {
    throw new Error(
      `Missing or invalid project-local ${path.relative(root, file)}; see docs/aws-pilot.md`,
    );
  }
}
function safeFailure(error, label) {
  const raw = String(error.stderr ?? '') + ' ' + String(error.stdout ?? '');
  const action = raw.match(
    /(?:not authorized to perform:?|is not authorized to perform:?)\s*([a-z0-9-]+:[A-Za-z0-9]+)/i,
  )?.[1];
  const code = raw.match(/An error occurred \(([A-Za-z0-9.]+)\)/)?.[1];
  return new Error(
    `${label} failed${action ? `; missing permission ${action}` : ''}${code ? `; ${code}` : ''}. Raw output withheld; check project credentials, target and provisioning permissions.`,
  );
}
await mkdir(directory, { recursive: true });
assert.equal(
  await inside(directory),
  directory,
  'Private AWS directory must not be a link',
);
await inside(infra);
await writeFile(
  path.join(directory, 'terraform.rc'),
  'disable_checkpoint = true\nprovider_installation {\n direct {}\n}\n',
);
let target,
  env = awsEnvironment(process.env, root);
const configNames = [
  'main.tf',
  'outputs.tf',
  'providers.tf',
  'variables.tf',
  'versions.tf',
];
async function configuration() {
  const names = await readdir(infra);
  assert(
    !names.some((name) => /\.tfvars(?:\.json)?$/.test(name)),
    'Private variables must stay in .local/aws',
  );
  const files = Object.fromEntries(
    await Promise.all(
      names
        .filter((name) => /\.tf(?:\.json)?$/.test(name))
        .map(async (name) => [
          name,
          await readFile(await inside(path.join(infra, name)), 'utf8'),
        ]),
    ),
  );
  assertAwsConfig(files);
  return files;
}
async function terraform(args, print = false) {
  try {
    const result = await execute('terraform', [`-chdir=${infra}`, ...args], {
      cwd: root,
      env,
      windowsHide: true,
      timeout: 600000,
      maxBuffer: 16 * 1024 * 1024,
    });
    if (print && result.stdout.trim()) console.log(result.stdout.trim());
    return result.stdout;
  } catch (error) {
    throw safeFailure(error, 'Terraform ' + args[0]);
  }
}
async function aws(args, { allowMissing = false } = {}) {
  try {
    const result = await execute(
      'aws',
      [
        '--profile',
        'eventsphere-pilot',
        '--region',
        target.region,
        '--no-cli-pager',
        '--output',
        'json',
        '--cli-connect-timeout',
        '3',
        '--cli-read-timeout',
        '10',
        ...args,
      ],
      {
        cwd: root,
        env,
        windowsHide: true,
        timeout: 30000,
        maxBuffer: 1024 * 1024,
      },
    );
    return result.stdout.trim() ? JSON.parse(result.stdout) : {};
  } catch (error) {
    const code = String(error.stderr ?? '').match(
      /An error occurred \(([A-Za-z0-9.]+)\)/,
    )?.[1];
    if (
      allowMissing &&
      [
        'ResourceNotFoundException',
        'NotFoundException',
        'NoSuchEntity',
        'QueueDoesNotExist',
        'AWS.SimpleQueueService.NonExistentQueue',
      ].includes(code)
    )
      return undefined;
    throw safeFailure(error, 'AWS ' + args.slice(0, 2).join(' '));
  }
}
async function authenticateTarget() {
  target = targetConfig(await jsonFile(path.join(directory, 'target.json')));
  env = awsEnvironment(process.env, root, target);
  const credentials = await inside(env.AWS_SHARED_CREDENTIALS_FILE).catch(
    () => {
      throw new Error(
        'Missing .local/aws/credentials; populate it privately from infra/aws/access.example.txt',
      );
    },
  );
  const config = await inside(env.AWS_CONFIG_FILE).catch(() => {
    throw new Error(
      'Missing .local/aws/config; see infra/aws/config.example.txt',
    );
  });
  assert.equal(
    credentials,
    path.join(directory, 'credentials'),
    'Use the private project credential file directly',
  );
  assert.equal(
    config,
    path.join(directory, 'config'),
    'Use the private project config file directly',
  );
  assert(
    (await stat(credentials)).size < 65536 && (await stat(config)).size < 65536,
    'Project credential/config file too large',
  );
  projectProfile(
    await readFile(credentials, 'utf8'),
    await readFile(config, 'utf8'),
    target,
  );
  // This is the first authenticated API call; nothing runs on a missing target.
  assertAccount(await aws(['sts', 'get-caller-identity']), target);
  const stateFile = path.join(infra, 'terraform.tfstate');
  try {
    const state = JSON.parse(await readFile(stateFile, 'utf8'));
    if (state.resources?.length) {
      assert.equal(
        state.outputs?.account_id?.value,
        target.accountId,
        'Existing state belongs to another account',
      );
      assert.equal(
        state.outputs?.region?.value,
        target.region,
        'Existing state belongs to another region',
      );
      assert.equal(
        state.outputs?.prefix?.value,
        target.prefix,
        'Existing state belongs to another prefix',
      );
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await writeFile(
    path.join(directory, 'pilot.tfvars.json'),
    JSON.stringify(
      {
        account_id: target.accountId,
        region: target.region,
        prefix: target.prefix,
        reserved_concurrency: target.reservedConcurrency,
        credentials_file: credentials,
        config_file: config,
      },
      null,
      2,
    ) + '\n',
  );
}
async function fingerprint() {
  const hash = createHash('sha256');
  for (const name of configNames)
    hash.update(name).update(await readFile(path.join(infra, name)));
  hash.update(await readFile(path.join(infra, '.terraform.lock.hcl')));
  for (const service of ['catalogue', 'reservation'])
    hash.update(
      await readFile(
        path.join(root, `services/${service}/dist/lambda/function.zip`),
      ),
    );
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
  hash.update(
    await readFile(
      path.join(root, 'support/attendee-registration/dist/lambda/function.zip'),
    ),
  );
  hash.update(JSON.stringify(target));
  return hash.digest('hex');
}
async function outputs() {
  const result = JSON.parse(await terraform(['output', '-json']));
  return assertAwsOutputs(
    Object.fromEntries(
      Object.entries(result).map(([key, value]) => [key, value.value]),
    ),
    target,
  );
}
async function deployed() {
  const approved = await jsonFile(
    path.join(directory, 'deployment-review.json'),
  );
  assert.equal(approved.accountId, target.accountId);
  assert.equal(approved.region, target.region);
  assert.equal(approved.prefix, target.prefix);
  return outputs();
}
async function verifyGone(out) {
  for (const suffix of ['', '-dlq'])
    assert.equal(
      await aws(
        [
          'sqs',
          'get-queue-url',
          '--queue-name',
          target.prefix + '-reservation-confirmed' + suffix,
        ],
        { allowMissing: true },
      ),
      undefined,
      'Queue remains',
    );
  assert.equal(
    await aws(
      ['lambda', 'get-event-source-mapping', '--uuid', out.ticket_mapping_id],
      { allowMissing: true },
    ),
    undefined,
    'Mapping remains',
  );
  assert.equal(
    await aws(
      [
        'scheduler',
        'get-schedule',
        '--name',
        out.schedule_name,
        '--group-name',
        out.schedule_group_name,
      ],
      { allowMissing: true },
    ),
    undefined,
    'Schedule remains',
  );
  assert.equal(
    await aws(
      ['scheduler', 'get-schedule-group', '--name', out.schedule_group_name],
      { allowMissing: true },
    ),
    undefined,
    'Schedule group remains',
  );
  for (const name of [
    out.lambda_name,
    out.reservation_lambda_name,
    out.ticketing_lambda_name,
    out.publisher_lambda_name,
    out.registration_lambda_name,
  ])
    assert.equal(
      await aws(['lambda', 'get-function', '--function-name', name], {
        allowMissing: true,
      }),
      undefined,
      'Lambda remains',
    );
  for (const name of [
    out.table_name,
    out.capacity_table_name,
    out.reservation_table_name,
    out.ticket_table_name,
    out.entry_table_name,
  ])
    assert.equal(
      await aws(['dynamodb', 'describe-table', '--table-name', name], {
        allowMissing: true,
      }),
      undefined,
      'Table remains',
    );
  assert.equal(
    await aws(['apigateway', 'get-rest-api', '--rest-api-id', out.api_id], {
      allowMissing: true,
    }),
    undefined,
    'API remains',
  );
  assert.equal(
    await aws(
      ['cognito-idp', 'describe-user-pool', '--user-pool-id', out.pool_id],
      { allowMissing: true },
    ),
    undefined,
    'Pool remains',
  );
  for (const name of [
    out.role_name,
    out.reservation_role_name,
    out.ticketing_role_name,
    out.publisher_role_name,
    out.registration_role_name,
    out.scheduler_role_name,
  ])
    assert.equal(
      await aws(['iam', 'get-role', '--role-name', name], {
        allowMissing: true,
      }),
      undefined,
      'Role remains',
    );
  for (const name of [
    out.log_group_name,
    out.reservation_log_group_name,
    out.ticketing_log_group_name,
    out.publisher_log_group_name,
    out.registration_log_group_name,
  ]) {
    const result = await aws([
      'logs',
      'describe-log-groups',
      '--log-group-name-prefix',
      name,
      '--limit',
      '5',
      '--no-paginate',
    ]);
    assert(
      !result.nextToken &&
        !result.logGroups.some((group) => group.logGroupName === name),
      'Log absence not established',
    );
  }
}
try {
  await configuration();
  if (command === 'fmt') await terraform(['fmt', '-check', '-diff'], true);
  else if (command === 'graph') await terraform(['graph'], true);
  else if (command === 'init')
    await terraform(['init', '-input=false', '-no-color'], true);
  else if (command === 'validate')
    await terraform(['validate', '-no-color'], true);
  else {
    await authenticateTarget();
    if (command === 'plan' || command === 'destroy-plan') {
      const destroy = command === 'destroy-plan',
        file = path.join(
          directory,
          destroy ? 'destroy.tfplan' : 'apply.tfplan',
        ),
        before = destroy ? await outputs() : undefined;
      await terraform(
        [
          'plan',
          ...(destroy ? ['-destroy'] : []),
          '-input=false',
          '-no-color',
          '-lock-timeout=10s',
          '-var-file=' + path.join(directory, 'pilot.tfvars.json'),
          '-out',
          file,
        ],
        true,
      );
      const summary = reviewAwsPlan(
        JSON.parse(await terraform(['show', '-json', file])),
        target,
        destroy,
      );
      const result = {
        operation: destroy ? 'destroy' : 'apply',
        target,
        summary,
        before,
        fingerprint: await fingerprint(),
        planSha256: createHash('sha256')
          .update(await readFile(file))
          .digest('hex'),
        costSettings: {
          cognito:
            'LITE / classic / attendee self-registration with verified email / COGNITO_DEFAULT / no SMS',
          lambda: {
            coreMemoryMiB: 256,
            deployedFunctions: 5,
            coreBusinessApis: 3,
            catalogueTimeoutSeconds: 10,
            reservationTimeoutSeconds: 15,
            reservedConcurrencyPerFunction: target.reservedConcurrency,
          },
          api: { rate: 5, burst: 10, detailedMetrics: false },
          dynamo: '5 on-demand tables',
          logRetentionDays: 3,
          issuance: {
            publisherSchedule: 'rate(1 minute)',
            publisherBatchLimit: 5,
            publisherWorkDeadlineSeconds: 10,
            publisherTimeoutSeconds: 15,
            ticketingTimeoutSeconds: 15,
            queueVisibilitySeconds: 90,
            sourceRetentionDays: 4,
            dlqRetentionDays: 14,
            maxReceiveCount: 5,
            consumerMaxConcurrency: 2,
            partialBatchFailures: true,
            idleUsage: 'Scheduled invokes and empty SQS polling are possible',
          },
          registration: {
            artifact: 'attendee-registration',
            memoryMiB: 128,
            timeoutSeconds: 4,
            workDeadlineMs: 2500,
            verifiedEmailRequired: true,
            group: 'attendee',
            defaultEmailLimitsApply: true,
          },
          artifacts: [
            'catalogue',
            'reservation',
            'publisher',
            'ticketing',
            'attendee-registration',
          ],
          frontend: 'operator computer; no cloud hosting',
        },
      };
      await writeFile(file + '.json', JSON.stringify(result, null, 2) + '\n');
      console.log(JSON.stringify(result, null, 2));
    } else if (command === 'apply' || command === 'destroy') {
      const file = path.join(
          directory,
          command === 'destroy' ? 'destroy.tfplan' : 'apply.tfplan',
        ),
        review = await jsonFile(file + '.json');
      assert.equal(
        review.fingerprint,
        await fingerprint(),
        'Configuration/artifacts changed; make and review a new plan',
      );
      assert.equal(review.operation, command);
      assert.equal(
        review.planSha256,
        createHash('sha256')
          .update(await readFile(file))
          .digest('hex'),
        'Saved plan changed',
      );
      assertApproval(
        await jsonFile(path.join(directory, 'approval.json')),
        review,
        target,
        command,
      );
      reviewAwsPlan(
        JSON.parse(await terraform(['show', '-json', file])),
        target,
        command === 'destroy',
      );
      await terraform(
        ['apply', '-input=false', '-no-color', '-lock-timeout=10s', file],
        true,
      );
      await unlink(path.join(directory, 'approval.json'));
      if (command === 'destroy') {
        await verifyGone(review.before);
        const state = JSON.parse(await terraform(['show', '-json']));
        assert(
          !(state.values?.root_module?.resources ?? []).length,
          'AWS state still owns resources',
        );
        await writeFile(
          path.join(directory, 'removal.json'),
          JSON.stringify(
            { verified: true, target, removed: review.before },
            null,
            2,
          ) + '\n',
        );
        await unlink(path.join(directory, 'deployment-review.json')).catch(
          () => {},
        );
        console.log(
          'Exact owned API/Lambdas/tables/pool/roles/logs verified absent.',
        );
      } else {
        await writeFile(
          path.join(directory, 'deployment-review.json'),
          JSON.stringify(
            {
              accountId: target.accountId,
              region: target.region,
              prefix: target.prefix,
              planSha256: review.planSha256,
            },
            null,
            2,
          ) + '\n',
        );
        console.log(JSON.stringify(await outputs(), null, 2));
      }
    } else if (command.startsWith('publication:')) {
      assert(
        /^res_[a-f0-9]{64}$/.test(process.argv[3]),
        'Invalid exact reservation ID',
      );
      const out = await deployed();
      const r = await execute(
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
            DEPLOYMENT_ENV: 'aws',
            DEPLOYMENT_REGION: target.region,
            DEPLOYMENT_ACCOUNT_ID: target.accountId,
            DEPLOYMENT_PREFIX: target.prefix,
            RESERVATION_TABLE_NAME: out.reservation_table_name,
            RESERVATION_CAPACITY_TABLE: out.capacity_table_name,
          },
          windowsHide: true,
          timeout: 10000,
        },
      ).catch((e) => {
        throw safeFailure(e, 'Publication recovery');
      });
      console.log(r.stdout.trim());
    } else if (command === 'publisher:run') {
      const out = await deployed();
      const requestFile = path.join(directory, 'publisher-request.json'),
        responseFile = path.join(directory, 'publisher-response.json');
      try {
        await writeFile(requestFile, '{}');
        const result = await aws([
          'lambda',
          'invoke',
          '--function-name',
          out.publisher_lambda_name,
          '--payload',
          'fileb://' + requestFile,
          responseFile,
        ]);
        assert(
          !result.FunctionError,
          'Publisher failed; inspect safe owned logs',
        );
        const response = JSON.parse(await readFile(responseFile, 'utf8'));
        assert(
          ['sent', 'retry', 'blocked', 'skipped'].every((k) =>
            Number.isInteger(response[k]),
          ),
        );
        console.log(JSON.stringify(response));
      } finally {
        await unlink(requestFile).catch(() => {});
        await unlink(responseFile).catch(() => {});
      }
    } else if (command === 'outputs')
      console.log(JSON.stringify(await outputs(), null, 2));
    else if (command === 'seed') {
      const out = await deployed();
      for (const service of ['catalogue', 'reservation']) {
        let result;
        try {
          result = await execute(
            process.execPath,
            [path.join(root, `services/${service}/dist/seed.cjs`)],
            {
              cwd: root,
              env: {
                ...env,
                DEPLOYMENT_ENV: 'aws',
                DEPLOYMENT_PREFIX: target.prefix,
                DEPLOYMENT_REGION: target.region,
                CATALOGUE_TABLE_NAME: out.table_name,
                RESERVATION_CAPACITY_TABLE: out.capacity_table_name,
                RESERVATION_TABLE_NAME: out.reservation_table_name,
              },
              windowsHide: true,
              timeout: 60000,
              maxBuffer: 65536,
            },
          );
        } catch {
          throw new Error(
            'Scoped seed failed safely; check fixture conflicts/configuration. Existing contents were not reset.',
          );
        }
        console.log(result.stdout.trim());
      }
    } else if (command === 'users') {
      const out = await deployed(),
        input = await jsonFile(path.join(directory, 'users.json'));
      const users = pilotUsers;
      validatePilotPasswords(input);
      const requestFile = path.join(directory, 'private-request.json');
      try {
        for (const [name, group] of users) {
          try {
            await aws([
              'cognito-idp',
              'admin-get-user',
              '--user-pool-id',
              out.pool_id,
              '--username',
              name,
            ]);
          } catch (error) {
            if (!error.message.includes('UserNotFoundException')) throw error;
            await aws([
              'cognito-idp',
              'admin-create-user',
              '--user-pool-id',
              out.pool_id,
              '--username',
              name,
              '--message-action',
              'SUPPRESS',
            ]);
          }
          await writeFile(
            requestFile,
            JSON.stringify({
              UserPoolId: out.pool_id,
              Username: name,
              Password: input[name],
              Permanent: true,
            }),
            { mode: 0o600 },
          );
          await aws([
            'cognito-idp',
            'admin-set-user-password',
            '--cli-input-json',
            'file://' + requestFile,
          ]);
          await unlink(requestFile);
          await aws([
            'cognito-idp',
            'admin-add-user-to-group',
            '--user-pool-id',
            out.pool_id,
            '--username',
            name,
            '--group-name',
            group,
          ]);
        }
      } finally {
        await unlink(requestFile).catch(() => {});
      }
      console.log(
        'Five synthetic users configured with suppressed messages; passwords omitted.',
      );
    } else if (command === 'web') {
      const out = await deployed(),
        require = createRequire(
          new URL('../apps/web/package.json', import.meta.url),
        ),
        vite = path.join(
          path.dirname(require.resolve('vite/package.json')),
          'bin/vite.js',
        );
      const publicEnv = Object.fromEntries(
        Object.entries(env).filter(
          ([key]) => !/^(AWS_|TF_|DEPLOYMENT_|BOTO)/i.test(key),
        ),
      );
      const child = spawn(
        process.execPath,
        [vite, '--host', 'localhost', '--port', '5173', '--strictPort'],
        {
          cwd: path.join(root, 'apps/web'),
          windowsHide: true,
          stdio: 'inherit',
          env: {
            ...publicEnv,
            CATALOGUE_PROXY_TARGET: out.gateway_base_url,
            RESERVATION_PROXY_TARGET: out.gateway_base_url,
            TICKETING_PROXY_TARGET: out.gateway_base_url,
            VITE_DEPLOYMENT_ENV: 'aws',
            VITE_API_BASE_URL: '',
            VITE_AWS_REGION: out.region,
            VITE_COGNITO_POOL_ID: out.pool_id,
            VITE_COGNITO_CLIENT_ID: out.client_id,
            VITE_COGNITO_DOMAIN: out.cognito_domain,
            VITE_HEALTH_SERVICES: 'catalogue,reservation,ticketing',
          },
        },
      );
      const stop = () => child.kill('SIGTERM');
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
      const code = await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('exit', resolve);
      });
      process.exitCode = typeof code === 'number' ? code : 0;
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
