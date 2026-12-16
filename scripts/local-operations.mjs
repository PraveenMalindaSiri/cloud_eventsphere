// Small local operations used by the PowerShell entry points. Importing is offline.
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, writeFile, mkdir, realpath } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { pilotUsers, validatePilotPasswords } from './aws-user-input.mjs';
import { unlink } from 'node:fs/promises';
import { operatorConfiguration } from './local-safety.mjs';
import {
  awsEnvironment,
  assertAccount,
  assertAwsOutputs,
  reviewAwsPlan,
  verifyResourceAbsence,
} from './aws-safety.mjs';
import { buildFrontend, assertHostingReady } from './frontend-publish.mjs';
import {
  publicationOrder,
  assetMetadata,
  invalidationPaths,
  sha256,
} from './frontend-safety.mjs';

const execute = promisify(execFile);
// Render only service reason categories and action names, never raw stderr or argv.
export function awsFailureReason(stderr) {
  const text = String(stderr);
  const action =
    /(?:perform:?|action:)\s*([a-z0-9-]+:[A-Za-z][A-Za-z0-9]*)\b/i.exec(
      text,
    )?.[1];
  const reasons = [
    [/explicit deny/i, 'an explicit deny applies'],
    [
      /no identity-based policy allows/i,
      'no identity-based policy allows this action',
    ],
    [
      /no resource-based policy allows/i,
      'no resource-based policy allows this action',
    ],
    [
      /not authorized|access denied/i,
      'access denied; inspect the operator permissions',
    ],
    [/expired/i, 'session expired; renew the project-local credentials'],
    [
      /invalid.*token/i,
      'invalid session token; inspect the project-local credentials',
    ],
  ];
  const reason = reasons.find(([pattern]) => pattern.test(text))?.[1];
  return [action && `Denied action ${action}`, reason]
    .filter(Boolean)
    .join('; ');
}
const absent = new Set([
  '404',
  'NoSuchBucket',
  'NoSuchKey',
  'NoSuchEntity',
  'ResourceNotFoundException',
  'NotFoundException',
  'NoSuchDistribution',
  'NoSuchFunctionExists',
  'NoSuchOriginAccessControl',
  'NoSuchCachePolicy',
  'NoSuchResponseHeadersPolicy',
  'AWS.SimpleQueueService.NonExistentQueue',
  'QueueDoesNotExist',
]);
export async function localContext(root, run = execute) {
  const configuration = await operatorConfiguration(root);
  const { target } = configuration;
  const env = awsEnvironment(process.env, configuration.root, target);
  const aws = async (args, { allowMissing = false } = {}) => {
    try {
      const r = await run(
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
          '5',
          '--cli-read-timeout',
          '60',
          ...args,
        ],
        {
          cwd: root,
          env,
          windowsHide: true,
          timeout: args[1] === 'wait' ? 900000 : 120000,
          maxBuffer: 8 * 1024 * 1024,
        },
      );
      return r.stdout.trim() ? JSON.parse(r.stdout) : {};
    } catch (e) {
      const code = String(e.stderr).match(
        /An error occurred \(([A-Za-z0-9.]+)\)/,
      )?.[1];
      if (allowMissing && absent.has(code)) return undefined;
      throw new Error(
        `AWS ${args[0]} ${args[1]} failed${code ? ` (${code})` : ''}. ${awsFailureReason(e.stderr) || 'Service reason omitted because it is not safely recognized; inspect the operation and local configuration.'} No retry; retain local state and inspect the operation.`,
        { cause: e },
      );
    }
  };
  return { ...configuration, env, aws };
}
export async function runtimeInventory(state, target, aws) {
  const find = (type, name) =>
    state.resources.find((r) => r.type === type && r.name === name)
      ?.instances[0].attributes;
  const bucket = find('aws_s3_bucket', 'frontend')?.id;
  const objects = [];
  if (bucket) {
    assert.equal(
      bucket,
      `${target.prefix}-${target.accountId}-${target.region}-web`,
    );
    const common = [
      '--bucket',
      bucket,
      '--expected-bucket-owner',
      target.accountId,
    ];
    if (
      await aws(['s3api', 'head-bucket', ...common], { allowMissing: true })
    ) {
      const tags = await aws(['s3api', 'get-bucket-tagging', ...common]);
      assert.equal(
        tags.TagSet.find((t) => t.Key === 'Project')?.Value,
        target.prefix,
        'Frontend bucket ownership tag differs',
      );
      assert(
        !(await aws(['s3api', 'get-bucket-versioning', ...common])).Status,
        'Versioned frontend bucket requires separate exact-version review',
      );
      const list = await aws([
        's3api',
        'list-objects-v2',
        ...common,
        '--max-keys',
        '1000',
        '--no-paginate',
      ]);
      assert(!list.IsTruncated, 'Frontend inventory exceeds safety bound');
      for (const row of list.Contents ?? []) {
        assetMetadata(row.Key);
        objects.push({ key: row.Key, etag: row.ETag, size: row.Size });
      }
    }
  }
  const group = find('aws_scheduler_schedule_group', 'issuance');
  const schedules = [];
  if (
    group &&
    (await aws(['scheduler', 'get-schedule-group', '--name', group.name], {
      allowMissing: true,
    }))
  ) {
    assert.equal(group.name, target.prefix + '-issuance');
    const tags = await aws([
      'scheduler',
      'list-tags-for-resource',
      '--resource-arn',
      group.arn,
    ]);
    assert.equal(
      tags.Tags.find((t) => t.Key === 'Project')?.Value,
      target.prefix,
      'Schedule group ownership differs',
    );
    const list = await aws([
      'scheduler',
      'list-schedules',
      '--group-name',
      group.name,
      '--max-results',
      '100',
      '--no-paginate',
    ]);
    assert(!list.NextToken, 'Schedule inventory exceeds safety bound');
    const managed = find('aws_scheduler_schedule', 'publisher')?.name;
    for (const item of list.Schedules ?? []) {
      if (item.Name === managed) continue;
      const schedule = await aws([
        'scheduler',
        'get-schedule',
        '--group-name',
        group.name,
        '--name',
        item.Name,
      ]);
      assert.equal(schedule.GroupName, group.name);
      assert.equal(
        schedule.Target.Arn,
        find('aws_lambda_function', 'publisher')?.arn,
        'Unexpected dynamic schedule target; inspect manually',
      );
      assert.equal(
        schedule.Target.RoleArn,
        find('aws_iam_role', 'scheduler')?.arn,
        'Unexpected dynamic schedule role',
      );
      assert(
        schedule.Name.startsWith(target.prefix + '-'),
        'Unexpected dynamic schedule name',
      );
      schedules.push(schedule);
    }
  }
  return {
    bucket,
    objects: objects.sort((a, b) => a.key.localeCompare(b.key)),
    schedules: schedules.sort((a, b) => a.Name.localeCompare(b.Name)),
  };
}
export async function publishAssets(root, out, target, aws, files) {
  for (const row of publicationOrder(files)) {
    const source = path.join(root, 'apps/web/dist', row.key);
    assert.equal(await realpath(source), source);
    assert.equal(sha256(await readFile(source)), row.sha256);
    const checksum = Buffer.from(row.sha256, 'hex').toString('base64');
    const common = [
      '--bucket',
      out.frontend_bucket,
      '--expected-bucket-owner',
      target.accountId,
      '--key',
      row.key,
    ];
    await aws([
      's3api',
      'put-object',
      ...common,
      '--body',
      source,
      '--content-type',
      row.contentType,
      '--cache-control',
      row.cacheControl,
      '--checksum-algorithm',
      'SHA256',
      '--checksum-sha256',
      checksum,
    ]);
    const actual = await aws([
      's3api',
      'head-object',
      ...common,
      '--checksum-mode',
      'ENABLED',
    ]);
    assert.equal(
      actual.ChecksumSHA256,
      checksum,
      'Published object checksum differs',
    );
    assert.equal(actual.ContentLength, row.size);
    assert.equal(actual.ContentType, row.contentType);
    assert.equal(actual.CacheControl, row.cacheControl);
  }
}
async function main() {
  const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
  const command = process.argv[2];
  assert(
    [
      'inspect',
      'review-plan',
      'runtime',
      'cleanup-runtime',
      'verify-destroy',
      'outputs',
      'seed',
      'users',
      'publisher:run',
      'publication:inspect',
      'publication:requeue',
      'web',
      'publish',
    ].includes(command),
    'Unknown local operation. See the operator guide; no AWS operation started.',
  );
  const c = await localContext(root);
  const directory = path.join(root, '.local/aws/application');
  const json = async (file) => JSON.parse(await readFile(file, 'utf8'));
  const save = (name, value) =>
    writeFile(
      path.join(directory, name),
      JSON.stringify(value, null, 2) + '\n',
      { mode: 0o600 },
    );
  if (command === 'inspect') {
    await mkdir(directory, { recursive: true });
    await writeFile(
      path.join(directory, 'terraform.rc'),
      'disable_checkpoint = true\nprovider_installation { direct {} }\n',
    );
    await save('inputs.tfvars.json', {
      account_id: c.target.accountId,
      region: c.target.region,
      prefix: c.target.prefix,
      reserved_concurrency: c.target.reservedConcurrency,
      credentials_file: c.credentials,
      config_file: c.config,
    });
    console.log(
      JSON.stringify({
        ...c.target,
        stateFile: c.stateFile,
        data: c.data,
        empty:
          c.state.resources.length === 0 &&
          Object.keys(c.state.outputs ?? {}).length === 0,
      }),
    );
    return;
  }
  if (command === 'review-plan') {
    const plan = await json(path.join(directory, 'plan.json'));
    const summary = reviewAwsPlan(
      plan,
      c.target,
      process.argv[3] === 'destroy',
    );
    assert(!plan.errored && plan.complete, 'Incomplete Terraform plan');
    console.log(
      `Owned application plan checked: ${summary.length} addresses. Review Terraform output before confirming.`,
    );
    return;
  }
  assertAccount(await c.aws(['sts', 'get-caller-identity']), c.target);
  if (command === 'runtime') {
    const inventory = await runtimeInventory(c.state, c.target, c.aws);
    await save('runtime.json', {
      inventory,
      stateSha256: sha256(await readFile(c.stateFile)),
      resources: c.state.resources,
    });
    console.log(
      `Runtime cleanup after confirmation: ${inventory.objects.length} frontend objects, ${inventory.schedules.length} extra schedules. Data and Cognito users will be removed by Terraform.`,
    );
    for (const row of inventory.objects) console.log(`  object: ${row.key}`);
    for (const row of inventory.schedules)
      console.log(`  schedule: ${row.Name}`);
  } else if (command === 'cleanup-runtime') {
    const saved = await json(path.join(directory, 'runtime.json'));
    assert.equal(
      sha256(await readFile(c.stateFile)),
      saved.stateSha256,
      'State changed since review',
    );
    assert.deepEqual(
      await runtimeInventory(c.state, c.target, c.aws),
      saved.inventory,
      'Runtime objects changed since confirmation; create another review',
    );
    for (const row of saved.inventory.schedules)
      await c.aws([
        'scheduler',
        'delete-schedule',
        '--group-name',
        row.GroupName,
        '--name',
        row.Name,
      ]);
    for (const row of saved.inventory.objects)
      await c.aws([
        's3api',
        'delete-object',
        '--bucket',
        saved.inventory.bucket,
        '--expected-bucket-owner',
        c.target.accountId,
        '--key',
        row.key,
        '--if-match',
        row.etag,
      ]);
  } else if (command === 'verify-destroy') {
    assert.equal(c.state.resources.length, 0);
    assert.equal(Object.keys(c.state.outputs ?? {}).length, 0);
    const saved = await json(path.join(directory, 'runtime.json'));
    await verifyResourceAbsence(
      {
        resources: saved.resources.map((r) => ({
          address: `${r.type}.${r.name}`,
          type: r.type,
          attributes: r.instances[0].attributes,
        })),
      },
      c.target,
      c.aws,
    );
    console.log(
      'Application state is empty and reviewed owned resources are absent. Keep local state, origin metadata, configuration and backups.',
    );
  } else {
    const values = await json(path.join(directory, 'outputs.json'));
    assert.deepEqual(
      Object.keys(values).sort(),
      Object.keys(c.state.outputs ?? {}).sort(),
      'Outputs are stale; obtain fresh terraform output -json before this operation',
    );
    for (const [key, value] of Object.entries(values))
      assert.deepEqual(
        value.value,
        c.state.outputs[key].value,
        'Outputs differ from the current working state',
      );
    const out = assertAwsOutputs(
      Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.value])),
      c.target,
    );
    if (command === 'outputs') console.log(JSON.stringify(out, null, 2));
    else if (command === 'seed') {
      for (const service of ['catalogue', 'reservation']) {
        const r = await execute(
          process.execPath,
          [path.join(root, `services/${service}/dist/seed.cjs`)],
          {
            cwd: root,
            env: {
              ...c.env,
              DEPLOYMENT_ENV: 'aws',
              DEPLOYMENT_REGION: c.target.region,
              DEPLOYMENT_PREFIX: c.target.prefix,
              CATALOGUE_TABLE_NAME: out.table_name,
              RESERVATION_CAPACITY_TABLE: out.capacity_table_name,
              RESERVATION_TABLE_NAME: out.reservation_table_name,
            },
            windowsHide: true,
            timeout: 60000,
          },
        );
        console.log(r.stdout.trim());
      }
    } else if (command === 'users') {
      const passwords = await json(path.join(root, '.local/aws/users.json'));
      validatePilotPasswords(passwords);
      const request = path.join(directory, 'user-request.json');
      try {
        for (const [name, group] of pilotUsers) {
          try {
            await c.aws([
              'cognito-idp',
              'admin-get-user',
              '--user-pool-id',
              out.pool_id,
              '--username',
              name,
            ]);
          } catch (e) {
            if (!e.message.includes('UserNotFoundException')) throw e;
            await c.aws([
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
            request,
            JSON.stringify({
              UserPoolId: out.pool_id,
              Username: name,
              Password: passwords[name],
              Permanent: true,
            }),
            { mode: 0o600 },
          );
          await c.aws([
            'cognito-idp',
            'admin-set-user-password',
            '--cli-input-json',
            'file://' + request,
          ]);
          await c.aws([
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
        await unlink(request).catch((e) => {
          if (e.code !== 'ENOENT') throw e;
        });
      }
      console.log(
        'Explicit synthetic user setup completed; passwords omitted.',
      );
    } else if (command === 'publisher:run') {
      const file = path.join(directory, 'publisher-response.json');
      const request = path.join(directory, 'publisher-request.json');
      await writeFile(request, '{}');
      const result = await c.aws([
        'lambda',
        'invoke',
        '--function-name',
        out.publisher_lambda_name,
        '--payload',
        'fileb://' + request,
        file,
      ]);
      assert(
        !result.FunctionError,
        'Publisher failed; inspect the private response.',
      );
      console.log('Owned publisher invoked; response retained privately.');
    } else if (
      ['publication:inspect', 'publication:requeue'].includes(command)
    ) {
      const reservation = process.argv[3];
      assert(
        /^res_[a-f0-9]{64}$/.test(reservation),
        'Supply one exact reservation ID',
      );
      const r = await execute(
        process.execPath,
        [
          path.join(root, 'services/reservation/dist/publication.cjs'),
          command.split(':')[1],
          reservation,
        ],
        {
          cwd: root,
          env: {
            ...c.env,
            DEPLOYMENT_ENV: 'aws',
            DEPLOYMENT_REGION: c.target.region,
            DEPLOYMENT_ACCOUNT_ID: c.target.accountId,
            DEPLOYMENT_PREFIX: c.target.prefix,
            RESERVATION_TABLE_NAME: out.reservation_table_name,
            RESERVATION_CAPACITY_TABLE: out.capacity_table_name,
          },
          windowsHide: true,
          timeout: 30000,
        },
      );
      console.log(r.stdout.trim());
    } else if (command === 'web') {
      const require = createRequire(path.join(root, 'apps/web/package.json'));
      const vite = path.join(
        path.dirname(require.resolve('vite/package.json')),
        'bin/vite.js',
      );
      const publicEnv = Object.fromEntries(
        Object.entries(c.env).filter(
          ([key]) =>
            !/^(AWS_|TF_|DEPLOYMENT_|BOTO|EVENTSPHERE_|VITE_)/i.test(key),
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
            EVENTSPHERE_AWS_GATEWAY_TARGET: out.gateway_base_url,
            VITE_DEPLOYMENT_ENV: 'aws',
            VITE_APP_ORIGIN: 'http://localhost:5173',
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
      process.removeListener('SIGINT', stop);
      process.removeListener('SIGTERM', stop);
      assert(code === 0 || code === null, 'Frontend preview failed');
    } else if (command === 'publish') {
      await assertHostingReady(c.aws, out, c.target);
      const built = await buildFrontend(root, c.env, out);
      await publishAssets(root, out, c.target, c.aws, built.files);
      await save('invalidation.json', {
        CallerReference: 'eventsphere-' + Date.now(),
        Paths: { Quantity: invalidationPaths.length, Items: invalidationPaths },
      });
      const invalidation = await c.aws([
        'cloudfront',
        'create-invalidation',
        '--distribution-id',
        out.frontend_distribution_id,
        '--invalidation-batch',
        'file://' + path.join(directory, 'invalidation.json'),
      ]);
      await c.aws([
        'cloudfront',
        'wait',
        'invalidation-completed',
        '--distribution-id',
        out.frontend_distribution_id,
        '--id',
        invalidation.Invalidation.Id,
      ]);
      console.log(`Application URL: ${out.frontend_origin}`);
    } else
      throw new Error(
        'Use inspect, review-plan, runtime, cleanup-runtime, verify-destroy, outputs, publish, seed, users, publisher:run or publication:inspect/requeue.',
      );
  }
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main().catch((error) => {
    console.error(error.message);
    console.error(
      'Stopped. Keep .local/aws/application state, backups and private plan/runtime files. No automatic retry or rollback.',
    );
    process.exitCode = 1;
  });
