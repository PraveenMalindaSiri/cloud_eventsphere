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
  providerAuthentication,
  projectProfile,
  assertAccount,
  assertAwsConfig,
  reviewAwsPlan,
  assertAwsOutputs,
  assertApproval,
  partialRemovalScope,
  assertUnpublishedFrontendEmpty,
  verifyPartialRemoval,
} from './aws-safety.mjs';
import { projectOutput, outputArguments } from './project-output.mjs';
import {
  frontendInputs,
  sha256,
  digest,
  hostingScope,
  frontendBucket,
} from './frontend-safety.mjs';
import {
  publishFrontend,
  cleanupInventory,
  deleteFrontendObjects,
} from './frontend-publish.mjs';
import { inspectGraph } from './terraform-graph.mjs';
import {
  sessionSettings,
  assertRunnerRole,
  assertBackend,
  stateIdentity,
  assertStateUnchanged,
} from './session-safety.mjs';
import { checkpointSession } from './session-store.mjs';
import {
  commandDiagnostic,
  processingDiagnostic,
  retainDiagnostic,
} from './session-diagnostics.mjs';

const infraFailures = new WeakMap();
export function safeInfraFailure(error) {
  const detail = infraFailures.get(error);
  return `AWS delivery failed: phase=${detail?.phase ?? 'controller'}; reason=${detail?.reason ?? 'processing-failed'}. Retain private records; no automatic retry.`;
}
export async function runAwsInfra(options = {}) {
  const context = {
    phase: 'controller',
    verifiedIdentity: false,
    parent: options.parent ?? process.env,
  };
  try {
    return await runAwsInfraCommand(options, context);
  } catch (error) {
    if (!infraFailures.has(error)) {
      try {
        await retainDiagnostic(
          context,
          processingDiagnostic(
            error,
            context.phase,
            context.parent,
            context.target,
            context.settings,
          ),
        );
      } catch {
        console.error(
          'Session diagnostic storage failed; no private reference available',
        );
      }
      infraFailures.set(error, {
        phase: context.phase,
        reason:
          error.code === 'ERR_ASSERTION'
            ? 'guard-rejected'
            : 'processing-failed',
      });
    }
    throw error;
  }
}

async function runAwsInfraCommand(
  {
    root: selectedRoot = fileURLToPath(new URL('../', import.meta.url)),
    args = process.argv.slice(2),
    parent = process.env,
    execute = promisify(execFile),
  } = {},
  context,
) {
  const root = await realpath(selectedRoot),
    directory = path.join(root, '.local/aws'),
    infra = path.join(root, 'infra/aws'),
    command = args[0];
  assert(
    (command?.startsWith('publication:')
      ? args.length === 2
      : [1, 3].includes(args.length)) &&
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
        'frontend:publish',
        'destroy-plan',
        'destroy',
      ].includes(command),
    'Use aws:infra -- init|fmt|validate|graph|plan|apply|outputs|seed|users|web|destroy-plan|destroy',
  );
  const phaseDirectory =
    args.length === 3
      ? await projectOutput(root, outputArguments(args.slice(1)))
      : directory;
  if (command === 'frontend:publish')
    assert.notEqual(
      phaseDirectory,
      directory,
      'Publishing requires --output-dir for stage evidence',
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
  const authMode = parent.EVENTSPHERE_AUTH_MODE ?? 'local';
  let target,
    settings,
    env = awsEnvironment(parent, root);
  Object.assign(context, { root, mode: authMode, aws });
  const configNames = [
    'frontend.tf',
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
        timeout: 7200000,
        maxBuffer: 16 * 1024 * 1024,
      });
      if (print && result.stdout.trim()) console.log(result.stdout.trim());
      return result.stdout;
    } catch (error) {
      await retainDiagnostic(
        context,
        commandDiagnostic(
          'terraform',
          error,
          parent,
          target,
          settings,
          context.phase,
        ),
      );
      const failure = safeFailure(error, 'Terraform ' + args[0]);
      infraFailures.set(failure, {
        phase: context.phase,
        reason: 'terraform-command-failed',
      });
      throw failure;
    }
  }
  async function aws(args, { allowMissing = false } = {}) {
    try {
      const result = await execute(
        'aws',
        [
          ...(authMode === 'local' ? ['--profile', 'eventsphere-pilot'] : []),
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
          'NoSuchDistribution',
          'NoSuchOriginAccessControl',
          'NoSuchFunctionExists',
          'NoSuchCachePolicy',
          'NoSuchResponseHeadersPolicy',
          'NoSuchBucket',
          '404',
        ].includes(code)
      )
        return undefined;
      throw safeFailure(error, 'AWS ' + args.slice(0, 2).join(' '));
    }
  }
  async function authenticateTarget() {
    target = targetConfig(await jsonFile(path.join(directory, 'target.json')));
    settings = sessionSettings(
      await jsonFile(path.join(directory, 'session.json')),
      target,
    );
    Object.assign(context, { target, settings });
    env = awsEnvironment(parent, root, target, authMode, settings);
    if (authMode === 'github') {
      await writeFile(path.join(directory, 'runner-empty-config'), '');
      assertRunnerRole(
        await aws(['sts', 'get-caller-identity']),
        target,
        settings,
      );
    }
    if (authMode === 'local') {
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
        (await stat(credentials)).size < 65536 &&
          (await stat(config)).size < 65536,
        'Project credential/config file too large',
      );
      projectProfile(
        await readFile(credentials, 'utf8'),
        await readFile(config, 'utf8'),
        target,
      );
      // This is the first authenticated API call; nothing runs on a missing target.
      assertAccount(await aws(['sts', 'get-caller-identity']), target);
    }
    context.verifiedIdentity = true;
    assertBackend(
      await jsonFile(path.join(env.TF_DATA_DIR, 'terraform.tfstate')),
      target,
      settings,
    );
    const connection = await jsonFile(
      path.join(directory, 'backend-connection.json'),
    );
    assert.equal(
      connection.lineage,
      settings.lineage,
      'Shared-state connection receipt required',
    );
    {
      const state = JSON.parse(await terraform(['state', 'pull']));
      stateIdentity(
        state,
        settings.lineage,
        (await import('./aws-safety.mjs')).awsAddresses,
      );
      if (state.resources?.length && Object.keys(state.outputs ?? {}).length) {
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
    }
    await writeFile(
      path.join(directory, 'pilot.tfvars.json'),
      JSON.stringify(
        {
          account_id: target.accountId,
          region: target.region,
          prefix: target.prefix,
          reserved_concurrency: target.reservedConcurrency,
          ...providerAuthentication(authMode),
        },
        null,
        2,
      ) + '\n',
    );
  }
  async function fingerprint() {
    return digest(await reviewInputs());
  }
  async function reviewInputs() {
    const config = [];
    for (const name of [
      ...configNames,
      'callback.js',
      '.terraform.lock.hcl',
    ].sort())
      config.push({
        path: 'infra/aws/' + name,
        sha256: sha256(await readFile(await inside(path.join(infra, name)))),
      });
    const artifacts = [];
    for (const [name, relative] of [
      ['catalogue', 'services/catalogue/dist/lambda/function.zip'],
      ['reservation', 'services/reservation/dist/lambda/function.zip'],
      ['publisher', 'services/reservation/dist/publisher/function.zip'],
      ['ticketing', 'services/ticketing/dist/lambda/function.zip'],
      [
        'attendee-registration',
        'support/attendee-registration/dist/lambda/function.zip',
      ],
    ])
      artifacts.push({
        name,
        path: relative,
        sha256: sha256(await readFile(await inside(path.join(root, relative)))),
      });
    return {
      target,
      configuration: { sha256: digest(config), files: config },
      artifacts,
      frontend: await frontendInputs(root),
    };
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
    if (['destroy-plan', 'destroy'].includes(command)) {
      try {
        await stat(path.join(directory, 'deployment-review.json'));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return interruptedFirstApply();
      }
    }
    const approved = await jsonFile(
      path.join(directory, 'deployment-review.json'),
    );
    assert.equal(approved.accountId, target.accountId);
    assert.equal(approved.region, target.region);
    assert.equal(approved.prefix, target.prefix);
    if (['destroy-plan', 'destroy'].includes(command) && approved.ownedOutputs)
      return assertAwsOutputs(approved.ownedOutputs, target);
    return outputs();
  }
  async function interruptedFirstApply() {
    const active = await jsonFile(
      path.join(root, '.local/aws-session/active.json'),
    );
    assert.deepEqual(active.target, target, 'Recovery session target differs');
    assert.deepEqual(active.settings, settings, 'Recovery backend differs');
    assert(
      active.operation === 'destroy' &&
        ['preparing', 'destroying'].includes(active.status),
      'Explicit interrupted-apply removal session required',
    );
    assert(
      active.originatingApply?.revision === active.revision &&
        active.originatingApply.session === active.deployedSession,
      'Original frozen revision/session binding required',
    );
    const applyFile = path.join(phaseDirectory, 'apply.tfplan');
    const scope = partialRemovalScope({
      state: JSON.parse(await terraform(['state', 'pull'])),
      target,
      lineage: settings.lineage,
      origin: active.originatingApply,
      review: await jsonFile(applyFile + '.json'),
      plan: JSON.parse(await terraform(['show', '-json', applyFile])),
      planSha256: sha256(await readFile(applyFile)),
      fingerprint: await fingerprint(),
    });
    assert(
      !(await readdir(phaseDirectory)).some((name) =>
        /^frontend-[a-f0-9]{64}/.test(name),
      ),
      'Missing-marker recovery cannot infer publication history',
    );
    await assertUnpublishedFrontendEmpty(aws, target);
    return scope;
  }
  async function verifyGone(out) {
    for (const [args, message] of [
      [
        [
          'cloudfront',
          'get-distribution',
          '--id',
          out.frontend_distribution_id,
        ],
        'Distribution remains',
      ],
      [
        [
          'cloudfront',
          'get-origin-access-control',
          '--id',
          out.frontend_oac_id,
        ],
        'OAC remains',
      ],
      [
        [
          'cloudfront',
          'describe-function',
          '--name',
          out.frontend_callback_name,
          '--stage',
          'DEVELOPMENT',
        ],
        'Callback remains',
      ],
      [
        [
          'cloudfront',
          'get-cache-policy',
          '--id',
          out.frontend_cache_policy_id,
        ],
        'Cache policy remains',
      ],
      [
        [
          'cloudfront',
          'get-response-headers-policy',
          '--id',
          out.frontend_headers_policy_id,
        ],
        'Response policy remains',
      ],
      [
        [
          's3api',
          'head-bucket',
          '--bucket',
          out.frontend_bucket,
          '--expected-bucket-owner',
          target.accountId,
        ],
        'Bucket remains',
      ],
    ])
      assert.equal(await aws(args, { allowMissing: true }), undefined, message);
    const domain = await aws([
      'cognito-idp',
      'describe-user-pool-domain',
      '--domain',
      target.prefix,
    ]);
    assert(
      !Object.keys(domain.DomainDescription ?? {}).length,
      'Cognito domain remains',
    );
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
  await configuration();
  if (command === 'fmt') await terraform(['fmt', '-check', '-diff'], true);
  else if (command === 'graph') {
    const dot = await terraform(['graph']);
    inspectGraph(dot);
    console.log(dot);
  } else if (command === 'init')
    throw new Error(
      'Use aws:session state-migrate or state-connect after explicit setup review; init is never implicit.',
    );
  else if (command === 'validate')
    await terraform(['validate', '-no-color'], true);
  else {
    context.phase = 'authentication';
    await authenticateTarget();
    context.phase = 'controller';
    if (command === 'plan' || command === 'destroy-plan') {
      const destroy = command === 'destroy-plan',
        file = path.join(
          phaseDirectory,
          destroy ? 'destroy.tfplan' : 'apply.tfplan',
        ),
        before = destroy ? await deployed() : undefined;
      const marker =
        destroy && !before.partial
          ? await jsonFile(path.join(directory, 'deployment-review.json'))
          : undefined;
      const history = marker?.frontendHistory
        ? await projectOutput(root, marker.frontendHistory)
        : phaseDirectory;
      const frontendCleanup = destroy
        ? before.partial
          ? []
          : await cleanupInventory(aws, before, target, history)
        : undefined;
      if (!destroy) {
        const state = JSON.parse(await terraform(['show', '-json']));
        if (!(state.values?.root_module?.resources ?? []).length) {
          assert.equal(
            await aws(
              [
                's3api',
                'head-bucket',
                '--bucket',
                frontendBucket(target),
                '--expected-bucket-owner',
                target.accountId,
              ],
              { allowMissing: true },
            ),
            undefined,
            'Deterministic frontend bucket already exists; do not adopt it or change its name silently',
          );
        }
      }
      if (phaseDirectory !== directory) {
        const exists = await stat(file).then(
          () => true,
          (e) => {
            if (e.code !== 'ENOENT') throw e;
            return false;
          },
        );
        assert(
          !exists,
          'Plan already exists; select a fresh run output directory',
        );
      }
      const stateBeforePlan = stateIdentity(
        JSON.parse(await terraform(['state', 'pull'])),
        settings.lineage,
      );
      context.phase = 'plan';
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
      context.phase = 'plan-json';
      const plan = JSON.parse(await terraform(['show', '-json', file]));
      context.phase = 'plan-review';
      const summary = reviewAwsPlan(plan, target, destroy);
      const expected = (await import('./aws-safety.mjs')).awsAddresses.size;
      assert(
        destroy
          ? summary.length > 0 && summary.length <= expected
          : summary.length === expected,
        'Plan inventory incomplete or outside the closed application scope',
      );
      context.phase = 'plan-fingerprint';
      const inputs = await reviewInputs();
      context.phase = 'plan-state-check';
      assertStateUnchanged(
        stateBeforePlan,
        stateIdentity(
          JSON.parse(await terraform(['state', 'pull'])),
          settings.lineage,
        ),
      );
      context.phase = 'plan-metadata';
      const result = {
        state: stateBeforePlan,
        createdAt: Date.now(),
        operation: destroy ? 'destroy' : 'apply',
        target,
        summary,
        before,
        fingerprint: digest(inputs),
        inputs,
        hostingScope: destroy ? undefined : hostingScope,
        frontendCleanup,
        frontendCleanupSha256: destroy ? digest(frontendCleanup) : undefined,
        frontendHistory: marker?.frontendHistory,
        computedOutputs: plan.output_changes,
        drift: (plan.resource_drift ?? []).map((row) => ({
          address: row.address,
          actions: row.change.actions,
        })),
        planSha256: createHash('sha256')
          .update(await readFile(file))
          .digest('hex'),
        costSettings: {
          cognito:
            'LITE / classic sign-in / in-app attendee or organiser signup with verified email / COGNITO_DEFAULT / no SMS',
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
          history: {
            index: 'attendee-by-created',
            owner: 'Reservation only',
            projection:
              'INCLUDE eventId, quantity, status; automatic reservationId/attendeeSubject/createdAt keys',
            reads: 'eventually consistent bounded Query, default 10/max 20',
            usage:
              'Additional index storage and confirmation write amplification; history Query reads are usage billed',
          },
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
            groups: ['attendee', 'organiser'],
            intent:
              'immutable custom:account_type; absent means attendee; invalid rejected',
            defaultEmailLimitsApply: true,
          },
          artifacts: [
            'catalogue',
            'reservation',
            'publisher',
            'ticketing',
            'attendee-registration',
          ],
          frontend: {
            bucket: frontendBucket(target),
            forceDestroy: false,
            encryption: 'AES256',
            priceClass: 'PriceClass_100',
            certificate: 'CloudFront default',
            paidPlan: false,
            invalidationPaths: hostingScope.invalidationPaths,
            maxInvalidations: 1,
            usage:
              'S3 storage/requests; CloudFront HTTPS requests, transfer and function invocations; no bill cap',
            assets:
              'Post-apply reviewed-source web build; max 200 files / 30 MiB, each <=10 MiB',
          },
        },
      };
      await writeFile(file + '.json', JSON.stringify(result, null, 2) + '\n');
      console.log(JSON.stringify(result, null, 2));
    } else if (command === 'apply' || command === 'destroy') {
      const file = path.join(
          phaseDirectory,
          command === 'destroy' ? 'destroy.tfplan' : 'apply.tfplan',
        ),
        review = await jsonFile(file + '.json');
      assert.equal(
        review.fingerprint,
        await fingerprint(),
        'Configuration/artifacts changed; make and review a new plan',
      );
      assert.equal(review.operation, command);
      assert(
        Date.now() - review.createdAt <= 86400000 &&
          Date.now() >= review.createdAt,
        'Saved plan expired',
      );
      assertStateUnchanged(
        review.state,
        stateIdentity(
          JSON.parse(await terraform(['state', 'pull'])),
          settings.lineage,
        ),
      );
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
      let current;
      if (command === 'destroy') {
        assert.equal(
          review.frontendCleanupSha256,
          digest(review.frontendCleanup),
        );
        current = await deployed();
        assert.deepEqual(
          current,
          review.before,
          'Owned outputs or partial scope changed since review',
        );
      }
      const consumed = path.join(
        phaseDirectory,
        `plan-consumed-${review.planSha256}.json`,
      );
      await writeFile(consumed, JSON.stringify({ consumedAt: Date.now() }), {
        flag: 'wx',
        mode: 0o600,
      });
      await checkpointSession(root, aws);
      if (command === 'destroy') {
        assert.equal(
          review.frontendCleanupSha256,
          digest(review.frontendCleanup),
        );
        const history = review.frontendHistory
          ? await projectOutput(root, review.frontendHistory)
          : phaseDirectory;
        if (!current.partial)
          await deleteFrontendObjects(
            aws,
            current,
            target,
            review.frontendCleanup,
            history,
            async (journal) => {
              await writeFile(
                path.join(phaseDirectory, 'frontend-cleanup.journal.json'),
                JSON.stringify(journal, null, 2) + '\n',
              );
              await checkpointSession(root, aws);
            },
          );
      }
      await terraform(
        ['apply', '-input=false', '-no-color', '-lock-timeout=10s', file],
        true,
      );
      await unlink(path.join(directory, 'approval.json'));
      if (command === 'destroy') {
        if (review.before.partial)
          await verifyPartialRemoval(review.before, target, aws);
        else await verifyGone(review.before);
        const state = JSON.parse(await terraform(['show', '-json']));
        assert(
          !(state.values?.root_module?.resources ?? []).length,
          'AWS state still owns resources',
        );
        const empty = JSON.parse(await terraform(['state', 'pull']));
        stateIdentity(
          empty,
          settings.lineage,
          (await import('./aws-safety.mjs')).awsAddresses,
        );
        assert(
          empty.resources.length === 0 &&
            Object.keys(empty.outputs ?? {}).length === 0,
          'Removal requires empty resources and outputs',
        );
        await writeFile(
          path.join(phaseDirectory, 'removal.json'),
          JSON.stringify(
            { verified: true, target, removed: review.before },
            null,
            2,
          ) + '\n',
        );
        await unlink(path.join(directory, 'deployment-review.json')).catch(
          () => {},
        );
        await checkpointSession(root, aws);
        console.log(
          review.before.partial
            ? 'Exact reviewed partial-owned resources verified absent; no complete deployment outputs inferred.'
            : 'Exact owned API/Lambdas/tables/pool/roles/logs verified absent.',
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
              fingerprint: review.fingerprint,
              reviewFile: path
                .relative(root, file + '.json')
                .replaceAll('\\', '/'),
              hostingScope: review.hostingScope,
              ownedOutputs: await outputs(),
            },
            null,
            2,
          ) + '\n',
        );
        await checkpointSession(root, aws);
        console.log(JSON.stringify(await outputs(), null, 2));
      }
    } else if (command === 'frontend:publish') {
      const out = await deployed();
      const markerFile = path.join(directory, 'deployment-review.json');
      const marker = await jsonFile(markerFile);
      const review = await jsonFile(path.join(root, marker.reviewFile));
      assert.equal(marker.planSha256, review.planSha256);
      assert.equal(marker.fingerprint, review.fingerprint);
      const history = path.relative(root, phaseDirectory).replaceAll('\\', '/');
      if (marker.frontendHistory)
        assert.equal(
          marker.frontendHistory,
          history,
          'Retain one publication history per deployment',
        );
      marker.frontendHistory = history;
      const checkFingerprint = async () =>
        assert.equal(
          await fingerprint(),
          review.fingerprint,
          'Reviewed source/artifacts changed',
        );
      await checkFingerprint();
      assert.deepEqual(marker.hostingScope, review.hostingScope);
      await writeFile(markerFile, JSON.stringify(marker, null, 2) + '\n');
      console.log(
        JSON.stringify(
          await publishFrontend({
            root,
            env,
            out,
            target,
            aws,
            directory: phaseDirectory,
            fingerprint: review.fingerprint,
            checkFingerprint,
            scope: marker.hostingScope,
            persist: () => checkpointSession(root, aws),
          }),
          null,
          2,
        ),
      );
    } else if (command.startsWith('publication:')) {
      assert(
        /^res_[a-f0-9]{64}$/.test(args[1]),
        'Invalid exact reservation ID',
      );
      const out = await deployed();
      const r = await execute(
        process.execPath,
        [
          path.join(root, 'services/reservation/dist/publication.cjs'),
          command.split(':')[1],
          args[1],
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
      process.exitCode = typeof code === 'number' ? code : 0;
    }
  }
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  runAwsInfra().catch((error) => {
    console.error(safeInfraFailure(error));
    process.exitCode = 1;
  });
