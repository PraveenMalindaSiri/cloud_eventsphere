// Explicit manual orchestration. Importing this file performs no I/O or cloud calls.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  mkdir,
  readFile,
  readdir,
  writeFile,
  copyFile,
  access,
  realpath,
  stat,
} from 'node:fs/promises';
import {
  targetConfig,
  awsEnvironment,
  projectProfile,
  assertAccount,
  assertAwsOutputs,
  awsAddresses,
} from './aws-safety.mjs';
import { sha256, digest, hostingScope } from './frontend-safety.mjs';
import { runAwsInfra } from './aws-deploy.mjs';
import { githubRead, resolveCi } from './delivery-setup.mjs';
import {
  commandDiagnostic,
  processingDiagnostic,
  retainDiagnostic,
} from './session-diagnostics.mjs';
import {
  sessionSettings,
  assertRunnerRole,
  backendConfig,
  assertBackend,
  stateIdentity,
  assertMigratedState,
  assertSessionApproval,
  checkedCi,
  safeUnzip,
  safeMember,
  sessionId,
  workPath,
  reviewedVersions,
  assertSupportBackup,
  stateLockKey,
  remainingVersions,
  supportDeletionOrder,
  reconcileVersionJournal,
} from './session-safety.mjs';
import {
  writeInside,
  putPrivate,
  getPrivate,
  persistSession,
  loadRecord,
  stateSnapshot,
  restoreFiles,
} from './session-store.mjs';

const execute = promisify(execFile);
const json = async (file) => JSON.parse(await readFile(file, 'utf8'));
const encode = (value) => JSON.stringify(value, null, 2) + '\n';
const failureDetails = new WeakMap();
const diagnosticPhases = new Set([
  'runner-environment',
  'terraform-version',
  'operator-authentication',
  'support-readiness',
  'operation-lease',
  'ci-selection',
  'ci-metadata-read',
  'ci-artifact-read',
  'state-read',
  'backend-init',
  'state-pull',
  'application-plan',
  'shared-backend-connection',
]);
export function safeSessionFailure(error) {
  const detail =
    error && typeof error === 'object' ? failureDetails.get(error) : undefined;
  return `Session failed: phase=${detail?.phase ?? 'controller'}; reason=${detail?.reason ?? 'operation-failed'}. Retain private records; no automatic retry.`;
}
export async function sessionPhase(phase, action) {
  assert(diagnosticPhases.has(phase), 'Unknown diagnostic phase');
  console.log(`Session phase: ${phase}; started`);
  try {
    const result = await action();
    console.log(`Session phase: ${phase}; completed`);
    return result;
  } catch (error) {
    // No exception messages, values, paths, arbitrary codes or stderr are logged.
    if (error && typeof error === 'object') {
      const previous = failureDetails.get(error);
      failureDetails.set(error, {
        phase: previous?.phase ?? phase,
        reason:
          previous?.reason ??
          (error.code === 'ERR_ASSERTION'
            ? 'guard-rejected'
            : 'operation-failed'),
      });
    }
    console.error(safeSessionFailure(error));
    throw error;
  }
}
const absentCodes = new Set([
  'NoSuchKey',
  'NoSuchBucket',
  'NoSuchEntity',
  '404',
]);
export function operations(
  root,
  target,
  settings,
  mode,
  parent = process.env,
  runProcess = execute,
) {
  const env = awsEnvironment(parent, root, target, mode, settings);
  let verifiedIdentity = false;
  async function run(program, args, options = {}) {
    try {
      return (
        await runProcess(program, args, {
          cwd: root,
          env,
          windowsHide: true,
          timeout: 7200000,
          maxBuffer: 32 * 1024 * 1024,
          ...options,
        })
      ).stdout;
    } catch (error) {
      const code = String(error.stderr ?? '').match(
        /An error occurred \(([A-Za-z0-9.]+)\)/,
      )?.[1];
      const failure = new Error(
        `${program} ${args[0]} failed${code ? ` (${code})` : ''}; raw output withheld. Retain private recovery records.`,
      );
      failure.awsCode = code;
      failureDetails.set(failure, {
        reason: [
          'AccessDenied',
          'AccessDeniedException',
          'UnauthorizedOperation',
        ].includes(code)
          ? 'aws-access-denied'
          : program === 'terraform'
            ? 'terraform-command-failed'
            : 'process-failed',
      });
      if (program === 'terraform')
        await diagnose(
          args.includes('pull') && args.includes('state')
            ? 'state-pull'
            : 'terraform',
          error,
        );
      throw failure;
    }
  }
  const diagnose = async (command, error, phase = 'command') =>
    retainDiagnostic(
      { root, target, settings, mode, parent, aws, verifiedIdentity },
      commandDiagnostic(command, error, parent, target, settings, phase),
    );
  const aws = async (args, options = {}) => {
    try {
      const text = await run('aws', [
        ...(mode === 'local' ? ['--profile', 'eventsphere-pilot'] : []),
        '--region',
        target.region,
        '--no-cli-pager',
        '--output',
        'json',
        '--cli-connect-timeout',
        '5',
        '--cli-read-timeout',
        '30',
        ...args,
      ]);
      const result = text.trim() ? JSON.parse(text) : {};
      if (args[0] === 'sts' && args[1] === 'get-caller-identity') {
        assertAccount(result, target);
        if (mode === 'github') assertRunnerRole(result, target, settings);
        verifiedIdentity = true;
      }
      return result;
    } catch (error) {
      if (options.allowMissing && absentCodes.has(error.awsCode))
        return undefined;
      throw error;
    }
  };
  const terraform = async (args, infra = 'infra/aws') =>
    run('terraform', [`-chdir=${path.join(root, infra)}`, ...args], {
      env: {
        ...env,
        ...(infra === 'infra/bootstrap'
          ? { TF_DATA_DIR: path.join(root, '.local/aws/bootstrap/data') }
          : {}),
      },
    });
  return { env, run, aws, terraform, diagnose };
}
async function authenticate(root, target, settings, mode, io) {
  await writeInside(
    root,
    '.local/aws/terraform.rc',
    'disable_checkpoint = true\nprovider_installation { direct {} }\n',
  );
  if (mode === 'local') {
    for (const name of ['credentials', 'config']) {
      const expected = path.join(root, '.local/aws', name);
      assert.equal(
        await realpath(expected),
        expected,
        'Private profile must be a direct project-local file',
      );
      assert(
        (await stat(expected)).size < 65536,
        'Private profile file exceeds bound',
      );
    }
    projectProfile(
      await readFile(path.join(root, '.local/aws/credentials'), 'utf8'),
      await readFile(path.join(root, '.local/aws/config'), 'utf8'),
      target,
    );
  } else await writeInside(root, '.local/aws/runner-empty-config', '');
  const identity = await io.aws(['sts', 'get-caller-identity']);
  assertAccount(identity, target);
  if (mode === 'github') assertRunnerRole(identity, target, settings);
}
export async function supportReady(root, target, settings, io) {
  const common = [
    '--bucket',
    settings.supportBucket,
    '--expected-bucket-owner',
    target.accountId,
  ];
  await io.aws(['s3api', 'head-bucket', ...common]);
  assert(
    (await io.aws(['s3api', 'get-bucket-versioning', ...common])).Status ===
      'Enabled',
    'Versioned support bucket required',
  );
  const encryption = await io.aws([
    's3api',
    'get-bucket-encryption',
    ...common,
  ]);
  assert(
    encryption.ServerSideEncryptionConfiguration.Rules.every(
      (r) => r.ApplyServerSideEncryptionByDefault.SSEAlgorithm === 'AES256',
    ),
    'SSE-S3 support bucket required',
  );
  const block = (await io.aws(['s3api', 'get-public-access-block', ...common]))
    .PublicAccessBlockConfiguration;
  assert(
    Object.values(block).length === 4 &&
      Object.values(block).every((v) => v === true),
    'Public support storage rejected',
  );
  const policy = JSON.parse(
    (await io.aws(['s3api', 'get-bucket-policy', ...common])).Policy,
  );
  assert(
    policy.Statement.some(
      (s) =>
        s.Effect === 'Deny' &&
        s.Condition?.Bool?.['aws:SecureTransport'] === 'false',
    ),
    'TLS bucket policy required',
  );
  await writeInside(
    root,
    '.local/aws/backend.json',
    encode(backendConfig(target, settings)),
  );
}
export async function assertNoActiveStateLock(aws, target, settings) {
  assert.equal(
    await aws(
      [
        's3api',
        'head-object',
        '--bucket',
        settings.supportBucket,
        '--expected-bucket-owner',
        target.accountId,
        '--key',
        stateLockKey,
      ],
      { allowMissing: true },
    ),
    undefined,
    'Active Terraform state lock; do not force-unlock or remove support',
  );
}
async function connect(root, target, settings, io) {
  return sessionPhase('shared-backend-connection', () =>
    connectUnchecked(root, target, settings, io),
  );
}
async function connectUnchecked(root, target, settings, io) {
  const state = JSON.parse(
    (
      await sessionPhase('state-read', () =>
        getPrivate(
          io.aws,
          target,
          settings,
          root,
          'application/terraform.tfstate',
        ),
      )
    ).toString(),
  );
  stateIdentity(state, settings.lineage, awsAddresses);
  await sessionPhase('backend-init', () =>
    io.terraform([
      'init',
      '-reconfigure',
      '-input=false',
      '-lockfile=readonly',
      '-backend-config=' + path.join(root, '.local/aws/backend.json'),
    ]),
  );
  assertBackend(
    await json(path.join(root, 'infra/aws/.terraform/terraform.tfstate')),
    target,
    settings,
  );
  const pulled = JSON.parse(
    await sessionPhase('state-pull', () => io.terraform(['state', 'pull'])),
  );
  stateIdentity(pulled, settings.lineage, awsAddresses);
  await writeInside(
    root,
    '.local/aws/backend-connection.json',
    encode({
      lineage: settings.lineage,
      backendSha256: digest(backendConfig(target, settings)),
    }),
  );
  return pulled;
}
export async function selectedSource(
  settings,
  reference,
  token,
  request = githubRead,
) {
  assert(
    /^[1-9]\d{0,19}:[1-9]\d{0,3}$/.test(reference),
    'Select CI run-id:attempt',
  );
  const [id, attempt] = reference.split(':');
  const run = await resolveCi(settings, reference, token, request);
  const listing = await request(
    settings,
    `/repos/${settings.repository}/actions/runs/${id}/artifacts?per_page=100`,
    token,
  );
  assert(
    listing.total_count <= 100,
    'Artifact list requires explicit bounded review',
  );
  const candidates = listing.artifacts.filter(
    (a) =>
      a.name === `lambda-${run.head_sha}-${id}-${attempt}` &&
      a.expired === false,
  );
  assert.equal(candidates.length, 1, 'CI packages missing/expired/ambiguous');
  const artifact = candidates[0];
  const archive = await request(
    settings,
    `/repos/${settings.repository}/actions/artifacts/${artifact.id}/zip`,
    token,
    true,
  );
  if (artifact.digest)
    assert(
      artifact.digest === 'sha256:' + sha256(archive),
      'GitHub artifact digest mismatch',
    );
  const files = safeUnzip(
    archive,
    (name) =>
      name === 'ci-lambda-summary.json' || /^(?:services|support)\//.test(name),
  );
  const summary = JSON.parse(
    Buffer.from(files['ci-lambda-summary.json']).toString(),
  );
  const revision = checkedCi(run, summary, files, settings, reference);
  return {
    files,
    revision,
    ci: {
      id,
      attempt,
      summary,
      artifactId: artifact.id,
      artifactSha256: sha256(archive),
    },
  };
}
export async function boundedChecks(out, request = fetch) {
  assert(
    /^https:\/\/d[a-z0-9]+\.cloudfront\.net$/.test(out.frontend_origin),
    'Owned HTTPS frontend required',
  );
  const rows = [
    ...[
      '/',
      '/index.html',
      '/auth/callback',
      '/organiser',
      '/my-bookings',
      '/register',
    ].map((p) => [out.frontend_origin + p, 200]),
    ...['catalogue', 'reservation', 'ticketing'].map((s) => [
      out.frontend_origin + `/api/v1/${s}/health`,
      200,
    ]),
    [out.frontend_origin + '/api/v1/reservation/reservations', 401],
  ];
  const results = [];
  for (const [url, expected] of rows) {
    const response = await request(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    assert.equal(response.status, expected, 'Bounded HTTPS acceptance failed');
    if (url.endsWith('/health')) {
      const health = await response.json();
      assert(
        health.status === 'ok' && health.service === url.split('/').at(-2),
        'Unexpected service health response',
      );
    } else await response.body?.cancel();
    results.push({ path: new URL(url).pathname, status: response.status });
  }
  return results;
}
export async function deliver(
  { root, target, settings, mode, request, operationId, parent = process.env },
  io,
  dependencies = {},
) {
  const select = dependencies.select ?? selectedSource;
  const command =
    dependencies.command ??
    ((name) =>
      runAwsInfra({
        root,
        args: [name, '--output-dir', workPath],
        parent: { ...parent, EVENTSPHERE_AUTH_MODE: mode },
        report: () => {},
      }));
  const head =
    dependencies.head ?? (() => io.run('git', ['rev-parse', 'HEAD']));
  const isPlan = request.operation === 'plan';
  assert(
    ['plan', 'apply', 'destroy-plan', 'destroy'].includes(request.operation),
    'Unknown operation',
  );
  sessionId(operationId);
  let record;
  if (isPlan) {
    const selected = await select(settings, request.reference, parent.GH_TOKEN);
    assert.equal(
      (await head()).trim(),
      selected.revision,
      'Check out the accepted CI Git commit first',
    );
    // The one-target lifecycle is create -> apply -> remove, with explicit publish retry.
    // A second deployment must not discard the packages/ownership of an active one.
    const pointer = await io.aws(
      [
        's3api',
        'head-object',
        '--bucket',
        settings.supportBucket,
        '--expected-bucket-owner',
        target.accountId,
        '--key',
        'sessions/deployment.json',
      ],
      { allowMissing: true },
    );
    if (pointer) {
      const active = JSON.parse(
        (
          await getPrivate(
            io.aws,
            target,
            settings,
            root,
            'sessions/deployment.json',
          )
        ).toString(),
      );
      assert.equal(
        active.status,
        'removed',
        'Remove the active/partial deployment before planning another revision',
      );
    }
    for (const name of (await import('./session-safety.mjs')).lambdaPaths)
      await writeInside(root, name, selected.files[name]);
    record = {
      version: 2,
      id: operationId,
      operation: 'apply',
      target,
      settings,
      revision: selected.revision,
      ci: selected.ci,
      status: 'preparing',
    };
  } else {
    record = await loadRecord(
      root,
      request.reference,
      target,
      settings,
      io.aws,
    );
    assert.equal(
      (await head()).trim(),
      record.revision,
      'Check out the deployed/planned Git commit first',
    );
    await restoreFiles(root, record, io.aws);
    if (request.operation === 'destroy-plan') {
      assert(
        [
          'deployed',
          'publication-incomplete',
          'apply-interrupted',
          'destroy-interrupted',
          'applying',
          'destroying',
        ].includes(record.status),
        'Use a deployed or partial session for removal',
      );
      record = removalSession(record, operationId);
      // Keep the originating apply files but prepare a fresh native removal plan.
      for (const name of ['destroy.tfplan', 'destroy.tfplan.json']) {
        await (
          await import('node:fs/promises')
        )
          .unlink(path.join(root, workPath, name))
          .catch((e) => {
            if (e.code !== 'ENOENT') throw e;
          });
      }
    }
  }
  await writeInside(root, '.local/aws-session/active.json', encode(record));
  const save = async () => {
    // Infra/publisher persistence may have updated file references within this process.
    const current = await json(
      path.join(root, '.local/aws-session/active.json'),
    );
    record.files = current.files;
    await writeInside(root, '.local/aws-session/active.json', encode(record));
    record = await persistSession(root, io.aws);
  };
  try {
    await connect(root, target, settings, io);
    if (isPlan || request.operation === 'destroy-plan') {
      await command(isPlan ? 'plan' : 'destroy-plan');
      const review = await json(
        path.join(
          root,
          workPath,
          isPlan ? 'apply.tfplan.json' : 'destroy.tfplan.json',
        ),
      );
      Object.assign(record, {
        status: 'planned',
        createdAt: review.createdAt,
        expiresAt: review.createdAt + 86400000,
        state: review.state,
        planSha256: review.planSha256,
        fingerprint: review.fingerprint,
        cleanupSha256: review.frontendCleanupSha256,
        summary: review.summary,
        cleanup: review.frontendCleanup,
      });
    } else {
      assert.equal(record.operation, request.operation, 'Wrong plan operation');
      assertSessionApproval(
        record,
        request,
        await stateSnapshot(root, io.aws, target, settings),
      );
      const review = await json(
        path.join(
          root,
          workPath,
          request.operation === 'apply'
            ? 'apply.tfplan.json'
            : 'destroy.tfplan.json',
        ),
      );
      assert(
        review.planSha256 === record.planSha256 &&
          review.fingerprint === record.fingerprint,
        'Plan review changed',
      );
      record.status = request.operation === 'apply' ? 'applying' : 'destroying';
      await save(); // A failure after this boundary remains removable from the real state.
      if (request.operation === 'apply')
        await putPrivate(
          io.aws,
          target,
          settings,
          root,
          'sessions/deployment.json',
          Buffer.from(
            encode({
              id: record.id,
              revision: record.revision,
              status: 'applying',
            }),
          ),
        );
      await writeInside(
        root,
        '.local/aws/approval.json',
        encode({
          operation: request.operation,
          accountId: target.accountId,
          region: target.region,
          prefix: target.prefix,
          planSha256: record.planSha256,
          ...(request.operation === 'apply'
            ? { hostingScope }
            : { frontendCleanupSha256: record.cleanupSha256 }),
        }),
      );
      await command(request.operation);
      if (request.operation === 'apply') {
        record.status = 'publication-incomplete';
        await save();
        await command('frontend:publish');
        const output = JSON.parse(await io.terraform(['output', '-json']));
        const out = Object.fromEntries(
          Object.entries(output).map(([key, value]) => [key, value.value]),
        );
        assertAwsOutputs(out, target);
        record.publicUrl = out.frontend_origin;
        record.checks = await (dependencies.checks ?? boundedChecks)(out);
        record.status = 'deployed';
      } else {
        const empty = JSON.parse(await io.terraform(['state', 'pull']));
        assert(
          empty.resources.length === 0 &&
            Object.keys(empty.outputs ?? {}).length === 0,
          'Application removal state not empty',
        );
        record.emptyState = stateIdentity(empty, settings.lineage);
        record.status = 'removed';
      }
      await putPrivate(
        io.aws,
        target,
        settings,
        root,
        'sessions/deployment.json',
        Buffer.from(
          encode({
            id: record.id,
            revision: record.revision,
            status: record.status,
          }),
        ),
      );
    }
  } catch (error) {
    if (record.status === 'applying') record.status = 'apply-interrupted';
    else if (record.status === 'destroying')
      record.status = 'destroy-interrupted';
    record.failure = processingDiagnostic(
      error,
      'command',
      parent,
      target,
      settings,
    );
    throw error;
  } finally {
    await save();
  }
  return record;
}
export function removalSession(record, operationId) {
  const originatingApply =
    record.operation === 'apply'
      ? {
          session: record.id,
          revision: record.revision,
          planSha256: record.planSha256,
          fingerprint: record.fingerprint,
          state: record.state,
        }
      : record.originatingApply;
  assert(
    originatingApply,
    'Original apply binding required for removal recovery',
  );
  return {
    ...record,
    id: sessionId(operationId),
    deployedSession: record.deployedSession ?? record.id,
    originatingApply,
    operation: 'destroy',
    status: 'preparing',
  };
}

async function main() {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const command = process.argv[2];
  assert(
    process.argv.length === 3,
    'Use npm run aws:session -- <command>; values belong in the private request file',
  );
  const mode = process.env.EVENTSPHERE_AUTH_MODE ?? 'local';
  for (const name of ['target.json', 'session.json']) {
    const expected = path.join(root, '.local/aws', name);
    assert.equal(
      await realpath(expected),
      expected,
      'Setup inputs must be direct project-local files',
    );
  }
  const target = targetConfig(
    await json(path.join(root, '.local/aws/target.json')),
  );
  const settings = sessionSettings(
    await json(path.join(root, '.local/aws/session.json')),
    target,
  );
  if (command === 'verify') {
    assert.equal(mode, 'local', 'Input verification is laptop-only');
    for (const name of ['credentials', 'config'])
      assert.equal(
        await realpath(path.join(root, '.local/aws', name)),
        path.join(root, '.local/aws', name),
        'Use direct project-local profile files',
      );
    projectProfile(
      await readFile(path.join(root, '.local/aws/credentials'), 'utf8'),
      await readFile(path.join(root, '.local/aws/config'), 'utf8'),
      target,
    );
    console.log(
      'Project target, verified repository/session settings and isolated profile structure valid; no AWS call or credential output.',
    );
    return;
  }
  const io = await sessionPhase('runner-environment', async () =>
    operations(root, target, settings, mode),
  );
  const version = JSON.parse(
    await sessionPhase('terraform-version', () =>
      io.run('terraform', ['version', '-json']),
    ),
  );
  assert.equal(
    version.terraform_version,
    '1.16.3',
    'Saved plans require Terraform 1.16.3',
  );
  await sessionPhase('operator-authentication', () =>
    authenticate(root, target, settings, mode, io),
  );
  if (
    command.startsWith('bootstrap-') ||
    command.startsWith('support-') ||
    command === 'backup' ||
    command === 'state-migrate'
  ) {
    assert.equal(
      mode,
      'local',
      'Bootstrap, backup and migration are laptop-only',
    );
    await operatorCommand(command, root, target, settings, io);
    return;
  }
  await sessionPhase('support-readiness', () =>
    supportReady(root, target, settings, io),
  );
  if (command === 'state-connect') {
    await connect(root, target, settings, io);
    return;
  }
  if (command === 'inspect' || command === 'publish-retry') {
    assert.equal(mode, 'local', 'Private inspection/retry is laptop-only');
    const input = await json(
      path.join(root, '.local/aws/session-request.json'),
    );
    const record = await loadRecord(
      root,
      input.reference,
      target,
      settings,
      io.aws,
    );
    assert.equal(
      (await io.run('git', ['rev-parse', 'HEAD'])).trim(),
      record.revision,
      'Check out the recorded Git revision first',
    );
    await restoreFiles(root, record, io.aws);
    if (command === 'inspect') {
      console.log(
        'Private plan review and retained files available under ' +
          workPath +
          '; no approval generated.',
      );
      return;
    }
    assert(
      ['publication-incomplete', 'deployed'].includes(record.status),
      'Successful infrastructure apply required',
    );
    await connect(root, target, settings, io);
    await writeInside(root, '.local/aws-session/active.json', encode(record));
    // Same conditional lease as delivery; the operator must also observe the non-overlap rule.
    const lease = await putPrivate(
      io.aws,
      target,
      settings,
      root,
      'sessions/operation-lock.json',
      Buffer.from(encode({ operation: 'publish-retry', reference: record.id })),
      ['--if-none-match', '*'],
    );
    try {
      await runAwsInfra({
        root,
        args: ['frontend:publish', '--output-dir', workPath],
        parent: process.env,
        report: () => {},
      });
      const output = JSON.parse(await io.terraform(['output', '-json']));
      const out = assertAwsOutputs(
        Object.fromEntries(
          Object.entries(output).map(([key, value]) => [key, value.value]),
        ),
        target,
      );
      record.publicUrl = out.frontend_origin;
      record.checks = await boundedChecks(out);
      record.status = 'deployed';
      delete record.failure;
      await putPrivate(
        io.aws,
        target,
        settings,
        root,
        'sessions/deployment.json',
        Buffer.from(
          encode({
            id: record.id,
            revision: record.revision,
            status: record.status,
          }),
        ),
      );
      console.log(
        'Frontend publication retried; run the bounded and browser checks in the guide.',
      );
    } catch (error) {
      record.status = 'publication-incomplete';
      record.failure = processingDiagnostic(
        error,
        'command',
        process.env,
        target,
        settings,
      );
      throw error;
    } finally {
      record.files = (
        await json(path.join(root, '.local/aws-session/active.json'))
      ).files;
      await writeInside(root, '.local/aws-session/active.json', encode(record));
      await persistSession(root, io.aws);
      await io.aws([
        's3api',
        'delete-object',
        '--bucket',
        settings.supportBucket,
        '--expected-bucket-owner',
        target.accountId,
        '--key',
        'sessions/operation-lock.json',
        '--if-match',
        lease.ETag,
      ]);
    }
    return;
  }
  assert.equal(command, 'run', 'Unknown session command');
  assert.equal(
    (
      await io.run('git', ['status', '--porcelain', '--untracked-files=no'])
    ).trim(),
    '',
    'Delivery requires a clean exact Git checkout',
  );
  const request =
    process.env.GITHUB_ACTIONS === 'true'
      ? {
          operation: process.env.SESSION_OPERATION,
          reference: process.env.SESSION_REFERENCE,
          planSha256: process.env.SESSION_PLAN_SHA256,
          fingerprint: process.env.SESSION_FINGERPRINT,
          targetConfirmation: process.env.SESSION_TARGET_CONFIRMATION,
          cleanupSha256: process.env.SESSION_CLEANUP_SHA256,
        }
      : await json(path.join(root, '.local/aws/session-request.json'));
  const operationId =
    process.env.GITHUB_ACTIONS === 'true'
      ? `run-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`
      : sessionId(request.operationId);
  const lock = await sessionPhase('operation-lease', () =>
    putPrivate(
      io.aws,
      target,
      settings,
      root,
      'sessions/operation-lock.json',
      Buffer.from(
        encode({
          operationId,
          operation: request.operation,
          startedAt: Date.now(),
        }),
      ),
      ['--if-none-match', '*'],
    ),
  );
  try {
    const record = await deliver(
      { root, target, settings, mode, request, operationId },
      io,
    );
    // Public review is deliberately small: no state, plans, target JSON or recovery archives.
    const receipt = {
      session: record.id,
      operation: record.operation,
      status: record.status,
      revision: record.revision,
      planSha256: record.planSha256,
      fingerprint: record.fingerprint,
      cleanupSha256: record.cleanupSha256,
      resources: record.summary,
      target: {
        account: 'ending ' + target.accountId.slice(-4),
        region: target.region,
        prefix: target.prefix,
      },
      cleanup: record.cleanup,
      publicUrl: record.publicUrl,
      checks: record.checks,
      expiresAt: record.expiresAt,
    };
    console.log(encode(receipt));
    if (process.env.GITHUB_STEP_SUMMARY)
      await writeFile(
        process.env.GITHUB_STEP_SUMMARY,
        '```json\n' + encode(receipt) + '```\n',
        { flag: 'a' },
      );
  } finally {
    await io.aws([
      's3api',
      'delete-object',
      '--bucket',
      settings.supportBucket,
      '--expected-bucket-owner',
      target.accountId,
      '--key',
      'sessions/operation-lock.json',
      '--if-match',
      lock.ETag,
    ]);
  }
}

// Defined below to keep laptop-only bootstrap/removal separate from runner operations.
export async function operatorCommand(command, root, target, settings, io) {
  const bootstrap = path.join(root, '.local/aws/bootstrap');
  await writeInside(root, '.local/aws/bootstrap/.guard', '');
  await writeInside(root, '.local/aws/bootstrap/data/.guard', '');
  await mkdir(bootstrap, { recursive: true });
  const request = await json(
    path.join(root, '.local/aws/session-request.json'),
  );
  assert(
    /^[a-z0-9-]{3,40}$/.test(request.reviewId),
    'Private request requires a simple reviewId',
  );
  const directory = path.join(bootstrap, 'reviews', request.reviewId);
  await writeInside(
    root,
    `.local/aws/bootstrap/reviews/${request.reviewId}/.guard`,
    '',
  );
  await mkdir(directory, { recursive: true });
  const bootstrapState = path.join(bootstrap, 'terraform.tfstate');
  try {
    assert.equal(
      await realpath(bootstrapState),
      bootstrapState,
      'Bootstrap state path redirected',
    );
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const common = [
    '--bucket',
    settings.supportBucket,
    '--expected-bucket-owner',
    target.accountId,
  ];
  const inventory = async () =>
    reviewedVersions(
      await io.aws([
        's3api',
        'list-object-versions',
        ...common,
        '--max-keys',
        '1000',
        '--no-paginate',
      ]),
    );
  const tfvars = path.join(bootstrap, 'inputs.tfvars.json');
  await writeFile(
    tfvars,
    encode({
      account_id: target.accountId,
      region: target.region,
      prefix: target.prefix,
      support_bucket: settings.supportBucket,
      oidc_subject: settings.oidcSubject,
      existing_oidc_provider_arn: settings.existingOidcProviderArn,
      credentials_file: io.env.AWS_SHARED_CREDENTIALS_FILE,
      config_file: io.env.AWS_CONFIG_FILE,
    }),
    { mode: 0o600 },
  );
  async function bootstrapFingerprint() {
    const files = [];
    for (const name of (await readdir(path.join(root, 'infra/bootstrap')))
      .filter((n) => n.endsWith('.tf') || n === '.terraform.lock.hcl')
      .sort())
      files.push([
        name,
        sha256(await readFile(path.join(root, 'infra/bootstrap', name))),
      ]);
    return digest({ target, settings, files });
  }
  const addresses = new Set([
    'aws_s3_bucket.session',
    'aws_s3_bucket_public_access_block.session',
    'aws_s3_bucket_ownership_controls.session',
    'aws_s3_bucket_versioning.session',
    'aws_s3_bucket_server_side_encryption_configuration.session',
    'aws_s3_bucket_policy.session',
    'aws_iam_role.delivery',
    'aws_iam_role_policy.delivery',
    ...(settings.existingOidcProviderArn === null
      ? ['aws_iam_openid_connect_provider.github[0]']
      : []),
  ]);
  const reviewPlan = (plan) => {
    for (const [key, value] of Object.entries({
      account_id: target.accountId,
      region: target.region,
      prefix: target.prefix,
      support_bucket: settings.supportBucket,
      oidc_subject: settings.oidcSubject,
      existing_oidc_provider_arn: settings.existingOidcProviderArn,
    }))
      assert.deepEqual(
        plan.variables[key].value,
        value,
        'Bootstrap plan setup changed',
      );
    const destroy = command.includes('destroy');
    const rows = plan.resource_changes ?? [];
    assert(
      destroy
        ? rows.length > 0 && rows.length <= addresses.size
        : rows.length === addresses.size,
      'Incomplete bootstrap plan',
    );
    for (const row of rows) {
      assert(
        addresses.has(row.address) &&
          row.provider_name === 'registry.terraform.io/hashicorp/aws',
        'Out-of-scope bootstrap resource',
      );
      assert(
        row.change.actions.every((a) =>
          (destroy ? ['no-op', 'delete'] : ['no-op', 'create']).includes(a),
        ),
        'Bootstrap update/replacement requires separate implementation review',
      );
    }
    return rows.map((r) => ({ address: r.address, actions: r.change.actions }));
  };
  if (command === 'bootstrap-init') {
    await io.terraform(
      [
        'init',
        '-input=false',
        '-lockfile=readonly',
        '-backend-config=path=' + bootstrapState,
      ],
      'infra/bootstrap',
    );
    console.log('Bootstrap local backend initialised; no resources applied.');
    return;
  }
  if (command === 'state-migrate') {
    await supportReady(root, target, settings, io);
    assert(
      typeof request.stateFile === 'string' &&
        safeMember(request.stateFile) &&
        /^(?:infra\/aws\/terraform\.tfstate|\.local\/aws-session\/backups\/[a-z0-9-]+\/application\.tfstate)$/.test(
          request.stateFile,
        ),
      'Choose the preserved original or verified empty backup',
    );
    assert.equal(
      await realpath(path.join(root, request.stateFile)),
      path.join(root, request.stateFile),
      'Preserved state path redirected',
    );
    const bytes = await readFile(path.join(root, request.stateFile));
    const state = JSON.parse(bytes.toString());
    stateIdentity(state, settings.lineage, awsAddresses);
    assert(
      state.resources.length === 0 &&
        Object.keys(state.outputs ?? {}).length === 0,
      'Automatic session migration accepts preserved empty state only',
    );
    assert(
      request.stateSha256 === sha256(bytes),
      'Review and confirm exact preserved state SHA256',
    );
    assert.equal(
      await io.aws(
        [
          's3api',
          'head-object',
          ...common,
          '--key',
          'application/terraform.tfstate',
        ],
        { allowMissing: true },
      ),
      undefined,
      'Remote state already exists; connect instead of migrating',
    );
    const migration = path.join(
      root,
      '.local/aws-session/migrations',
      request.reviewId,
    );
    await writeInside(root, '.local/aws-session/migrations/.guard', '');
    await mkdir(migration, { recursive: false });
    for (const name of (await readdir(path.join(root, 'infra/aws'))).filter(
      (n) =>
        n.endsWith('.tf') || n === '.terraform.lock.hcl' || n === 'callback.js',
    ))
      await copyFile(
        path.join(root, 'infra/aws', name),
        path.join(migration, name),
      );
    await writeFile(path.join(migration, 'preserved.tfstate'), bytes, {
      flag: 'wx',
      mode: 0o600,
    });
    for (const name of ['application.tfstate', 'migration-receipt.json'])
      await assert.rejects(
        access(
          path.join(root, '.local/aws-session/backups', request.reviewId, name),
        ),
        { code: 'ENOENT' },
        'Use a fresh migration review ID; preserve existing recovery records',
      );
    // Empty states are deliberately skipped by Terraform init -migrate-state.
    // This is an explicit create-only transfer, never a fallback for an init error.
    await assertNoActiveStateLock(io.aws, target, settings);
    const lease = await putPrivate(
      io.aws,
      target,
      settings,
      root,
      'sessions/operation-lock.json',
      Buffer.from(
        encode({
          operation: 'state-migrate',
          reviewId: request.reviewId,
        }),
      ),
      ['--if-none-match', '*'],
    );
    assert(lease.ETag, 'Migration lease ETag required');
    try {
      await io.run(
        'terraform',
        [
          '-chdir=' + migration,
          'init',
          '-reconfigure',
          '-input=false',
          '-lockfile=readonly',
          '-backend-config=' + path.join(root, '.local/aws/backend.json'),
        ],
        { env: { ...io.env, TF_DATA_DIR: path.join(migration, '.terraform') } },
      );
      assertBackend(
        await json(path.join(migration, '.terraform/terraform.tfstate')),
        target,
        settings,
      );
      const putExact = async (key, data, member) => {
        await writeInside(root, member, data);
        return io.aws([
          's3api',
          'put-object',
          ...common,
          '--key',
          key,
          '--body',
          path.join(root, member),
          '--server-side-encryption',
          'AES256',
          '--checksum-algorithm',
          'SHA256',
          '--checksum-sha256',
          Buffer.from(sha256(data), 'hex').toString('base64'),
          '--if-none-match',
          '*',
        ]);
      };
      const native = await putExact(
        stateLockKey,
        Buffer.from(
          encode({
            ID: randomUUID(),
            Operation: 'state-migrate',
            Info: request.reviewId,
            Who: 'EventSphere operator',
            Version: '1.16.3',
            Created: new Date().toISOString(),
            Path: settings.supportBucket + '/application/terraform.tfstate',
          }),
        ),
        '.local/aws-session/migrations/' +
          request.reviewId +
          '/native-lock.json',
      );
      assert(native.ETag, 'Native migration lock ETag required');
      try {
        const listing = await io.aws([
          's3api',
          'list-object-versions',
          ...common,
          '--prefix',
          'application/terraform.tfstate',
          '--max-keys',
          '1000',
          '--no-paginate',
        ]);
        assert(
          !listing.IsTruncated &&
            ![
              ...(listing.Versions ?? []),
              ...(listing.DeleteMarkers ?? []),
            ].some((row) => row.Key === 'application/terraform.tfstate'),
          'Remote state history exists; no initial transfer allowed',
        );
        assert.equal(
          await io.aws(
            [
              's3api',
              'head-object',
              ...common,
              '--key',
              'application/terraform.tfstate',
            ],
            { allowMissing: true },
          ),
          undefined,
          'Remote state appeared; no overwrite allowed',
        );
        assert(
          (await readFile(path.join(root, request.stateFile))).equals(bytes),
          'Preserved source changed during preparation',
        );
        await writeInside(
          root,
          '.local/aws-session/backups/' +
            request.reviewId +
            '/application.tfstate',
          bytes,
        );
        await putExact(
          'application/terraform.tfstate',
          bytes,
          '.local/aws-session/migrations/' +
            request.reviewId +
            '/transfer.tfstate',
        );
        const remote = await getPrivate(
          io.aws,
          target,
          settings,
          root,
          'application/terraform.tfstate',
        );
        assert(
          remote.equals(bytes),
          'Transferred state bytes differ; do not connect',
        );
        const transferred = JSON.parse(remote.toString());
        assertMigratedState(state, transferred, settings.lineage);
        assert.equal(
          transferred.serial,
          state.serial,
          'Transferred serial changed',
        );
        await writeInside(
          root,
          '.local/aws-session/backups/' +
            request.reviewId +
            '/migration-receipt.json',
          encode({
            before: stateIdentity(state, settings.lineage),
            after: stateIdentity(transferred, settings.lineage),
            originalBytesSha256: sha256(bytes),
            transfer: 'conditional-create-exact-empty-state',
          }),
        );
      } finally {
        await io.aws([
          's3api',
          'delete-object',
          ...common,
          '--key',
          stateLockKey,
          '--if-match',
          native.ETag,
        ]);
      }
      const connected = await connect(root, target, settings, io);
      assertMigratedState(state, connected, settings.lineage);
      assert.equal(connected.serial, state.serial, 'Connected serial changed');
    } finally {
      await io.aws([
        's3api',
        'delete-object',
        ...common,
        '--key',
        'sessions/operation-lock.json',
        '--if-match',
        lease.ETag,
      ]);
    }
    console.log(
      'Preserved empty state migrated and verified; original state bytes untouched.',
    );
    return;
  }
  if (command === 'backup') {
    await supportReady(root, target, settings, io);
    const state = await connect(root, target, settings, io);
    assert(
      state.resources.length === 0 &&
        Object.keys(state.outputs ?? {}).length === 0,
      'Remove the application before support backup/removal',
    );
    await assertNoActiveStateLock(io.aws, target, settings);
    const lock = await putPrivate(
      io.aws,
      target,
      settings,
      root,
      'sessions/operation-lock.json',
      Buffer.from(
        encode({ operation: 'support-removal', reviewId: request.reviewId }),
      ),
      ['--if-none-match', '*'],
    );
    const rows = await inventory();
    const backup = {
      verified: false,
      inventory: rows,
      inventorySha256: digest(rows),
      stateSha256: digest(state),
      files: [],
      leaseETag: lock.ETag,
      target,
      settings,
    };
    const base = `.local/aws-session/backups/${request.reviewId}`;
    await writeInside(root, base + '/application.tfstate', encode(state));
    for (const row of rows.filter((r) => !r.marker)) {
      const bytes = await getPrivate(
        io.aws,
        target,
        settings,
        root,
        row.key,
        row.version,
      );
      const name = base + '/objects/' + sha256(row.key + '\0' + row.version);
      await writeInside(root, name, bytes);
      assert.equal(
        sha256(await readFile(path.join(root, name))),
        sha256(bytes),
        'Backup bytes failed verification',
      );
      backup.files.push({ ...row, file: name, sha256: sha256(bytes) });
    }
    for (const suffix of ['', '.backup']) {
      try {
        const bytes = await readFile(bootstrapState + suffix);
        await writeInside(root, base + '/bootstrap.tfstate' + suffix, bytes);
        if (!suffix) backup.bootstrapStateSha256 = sha256(bytes);
      } catch (error) {
        if (error.code !== 'ENOENT' || !suffix) throw error;
      }
    }
    backup.verified = true;
    await writeInside(root, base + '/backup.json', encode(backup));
    assertSupportBackup(rows, backup, state, settings);
    console.log(
      'Latest empty application state, every reviewed object version and bootstrap state/backups saved and byte-verified. Support-removal lease retained.',
    );
    return;
  }
  if (command === 'support-unlock') {
    assert(
      request.acknowledgeNoRunningJob === true,
      'Explicit stopped-job confirmation required',
    );
    const bytes = await getPrivate(
      io.aws,
      target,
      settings,
      root,
      'sessions/operation-lock.json',
    );
    assert(
      request.lockSha256 === sha256(bytes),
      'Review the exact interrupted operation lease',
    );
    await assertNoActiveStateLock(io.aws, target, settings);
    const head = await io.aws([
      's3api',
      'head-object',
      ...common,
      '--key',
      'sessions/operation-lock.json',
    ]);
    await writeInside(
      root,
      `.local/aws-session/backups/${request.reviewId}/interrupted-lease.json`,
      bytes,
    );
    await io.aws([
      's3api',
      'delete-object',
      ...common,
      '--key',
      'sessions/operation-lock.json',
      '--if-match',
      head.ETag,
    ]);
    console.log(
      'Only the reviewed stopped-operation lease removed; Terraform state/locking unchanged.',
    );
    return;
  }
  assert(
    [
      'bootstrap-plan',
      'bootstrap-apply',
      'bootstrap-destroy-plan',
      'bootstrap-destroy',
    ].includes(command),
    'Unknown laptop operation',
  );
  const metadata = await json(path.join(bootstrap, 'data/terraform.tfstate'));
  assert(
    metadata.backend.type === 'local' &&
      metadata.backend.config.path === bootstrapState,
    'Bootstrap must use its separate project-local state',
  );
  const destroy = command.includes('destroy');
  const planFile = path.join(
    directory,
    destroy ? 'destroy.tfplan' : 'apply.tfplan',
  );
  const reviewFile = planFile + '.json';
  let removalBackup,
    currentInventory,
    priorRemoved = [];
  const backupId = request.backupId ?? request.reviewId;
  assert(/^[a-z0-9-]{3,40}$/.test(backupId), 'Invalid backup ID');
  if (destroy) {
    await assertNoActiveStateLock(io.aws, target, settings);
    removalBackup = await json(
      path.join(root, `.local/aws-session/backups/${backupId}/backup.json`),
    );
    const state = await json(
      path.join(
        root,
        `.local/aws-session/backups/${backupId}/application.tfstate`,
      ),
    );
    assertSupportBackup(
      removalBackup.inventory,
      removalBackup,
      state,
      settings,
    );
    if (request.previousReviewId) {
      assert(
        /^[a-z0-9-]{3,40}$/.test(request.previousReviewId),
        'Invalid previous cleanup review',
      );
      const journal = await json(
        path.join(
          bootstrap,
          'reviews',
          request.previousReviewId,
          'support-cleanup.journal.json',
        ),
      );
      assert(
        journal.originalInventorySha256 === removalBackup.inventorySha256,
        'Cleanup journal belongs to another backup',
      );
      currentInventory = await inventory();
      priorRemoved = reconcileVersionJournal(
        removalBackup.inventory,
        journal,
        currentInventory,
      );
    }
    currentInventory ??= await inventory();
    assert.deepEqual(
      currentInventory,
      remainingVersions(removalBackup.inventory, priorRemoved),
      'Unexpected versions or unaccounted missing recovery records',
    );
    for (const row of removalBackup.files) {
      assert(
        safeMember(row.file) &&
          row.file.startsWith(
            `.local/aws-session/backups/${backupId}/objects/`,
          ) &&
          /^[a-f0-9]{64}$/.test(row.sha256),
        'Unsafe backup member',
      );
      assert.equal(
        sha256(await readFile(path.join(root, row.file))),
        row.sha256,
        'Offline backup changed',
      );
    }
    assert.equal(
      sha256(
        await readFile(
          path.join(
            root,
            `.local/aws-session/backups/${backupId}/bootstrap.tfstate`,
          ),
        ),
      ),
      removalBackup.bootstrapStateSha256,
      'Bootstrap backup changed',
    );
    const stateVersion = removalBackup.inventory.find(
      (row) => row.key === 'application/terraform.tfstate' && row.latest,
    );
    assert(
      stateVersion && !stateVersion.marker,
      'Reviewed current state version required',
    );
    const stateFiles = removalBackup.files.filter(
      (row) =>
        row.key === stateVersion.key && row.version === stateVersion.version,
    );
    assert.equal(stateFiles.length, 1, 'Exact reviewed state backup required');
    const { file, sha256: stateHash, ...versionMetadata } = stateFiles[0];
    assert.deepEqual(
      versionMetadata,
      stateVersion,
      'State backup inventory differs',
    );
    const originalState = await readFile(path.join(root, file));
    assert.equal(
      sha256(originalState),
      stateHash,
      'Offline state backup changed',
    );
    assert.equal(
      originalState.length,
      stateVersion.size,
      'State backup size differs',
    );
    const original = JSON.parse(originalState.toString());
    stateIdentity(original, settings.lineage);
    assert(
      original.resources.length === 0 &&
        Object.keys(original.outputs ?? {}).length === 0,
      'Reviewed remote state must be empty',
    );
    assert.equal(original.serial, state.serial, 'State backup serial differs');
    const remote = await io.aws(
      [
        's3api',
        'head-object',
        ...common,
        '--key',
        'application/terraform.tfstate',
      ],
      { allowMissing: true },
    );
    if (remote) {
      assert.equal(
        remote.VersionId,
        stateVersion.version,
        'Latest state version changed since backup',
      );
      const latest = await getPrivate(
        io.aws,
        target,
        settings,
        root,
        'application/terraform.tfstate',
      );
      // The object backup preserves exact remote bytes; application.tfstate is
      // Terraform's pulled representation and can reorder check_results.
      assert(
        latest.equals(originalState),
        'Latest empty state changed since backup',
      );
    } else
      assert(
        priorRemoved.some((r) => r.key === 'application/terraform.tfstate'),
        'Missing state without a reviewed cleanup journal',
      );
  }
  if (command.endsWith('-plan')) {
    await assert.rejects(
      access(planFile),
      'Use a fresh reviewId; never overwrite a reviewed plan',
    );
    if (!destroy) {
      const existing = await io.aws(['s3api', 'head-bucket', ...common], {
        allowMissing: true,
      });
      const local = await readFile(bootstrapState, 'utf8').then(
        JSON.parse,
        (e) => {
          if (e.code !== 'ENOENT') throw e;
          return { resources: [] };
        },
      );
      assert(
        !existing || local.resources.length > 0,
        'Support bucket already exists outside this bootstrap state; no adoption',
      );
      if (settings.existingOidcProviderArn) {
        const provider = await io.aws([
          'iam',
          'get-open-id-connect-provider',
          '--open-id-connect-provider-arn',
          settings.existingOidcProviderArn,
        ]);
        assert(
          provider.Url === 'token.actions.githubusercontent.com' &&
            provider.ClientIDList.includes('sts.amazonaws.com'),
          'Shared OIDC provider mismatch',
        );
      } else if (local.resources.length === 0) {
        assert.equal(
          await io.aws(
            [
              'iam',
              'get-open-id-connect-provider',
              '--open-id-connect-provider-arn',
              `arn:aws:iam::${target.accountId}:oidc-provider/token.actions.githubusercontent.com`,
            ],
            { allowMissing: true },
          ),
          undefined,
          'Existing OIDC provider must be explicitly reused, never adopted',
        );
      }
    }
    await io.terraform(
      [
        'plan',
        ...(destroy ? ['-destroy'] : []),
        '-input=false',
        '-lock-timeout=10s',
        '-var-file=' + tfvars,
        '-out=' + planFile,
      ],
      'infra/bootstrap',
    );
    const plan = JSON.parse(
      await io.terraform(['show', '-json', planFile], 'infra/bootstrap'),
    );
    const review = {
      target,
      settings,
      createdAt: Date.now(),
      operation: destroy ? 'destroy' : 'apply',
      summary: reviewPlan(plan),
      changes: plan.resource_changes,
      planSha256: sha256(await readFile(planFile)),
      fingerprint: await bootstrapFingerprint(),
      stateSha256: await readFile(bootstrapState).then(sha256, (e) => {
        if (e.code !== 'ENOENT') throw e;
        return null;
      }),
      inventorySha256: currentInventory ? digest(currentInventory) : undefined,
    };
    await writeFile(reviewFile, encode(review), { flag: 'wx', mode: 0o600 });
    console.log(
      encode({
        reviewId: request.reviewId,
        operation: review.operation,
        resources: review.summary,
        planSha256: review.planSha256,
        fingerprint: review.fingerprint,
        cleanupSha256: review.inventorySha256,
      }),
    );
    return;
  }
  const review = await json(reviewFile);
  assert(
    request.targetConfirmation ===
      `${target.accountId}/${target.region}/${target.prefix}` &&
      request.planSha256 === review.planSha256 &&
      request.fingerprint === review.fingerprint,
    'Exact reviewed bootstrap approval required',
  );
  assert(
    Date.now() >= review.createdAt && Date.now() - review.createdAt <= 86400000,
    'Bootstrap plan expired',
  );
  assert.equal(
    review.fingerprint,
    await bootstrapFingerprint(),
    'Bootstrap configuration changed',
  );
  assert.equal(
    review.planSha256,
    sha256(await readFile(planFile)),
    'Bootstrap saved plan changed',
  );
  assert.equal(
    review.stateSha256,
    await readFile(bootstrapState).then(sha256, (e) => {
      if (e.code !== 'ENOENT') throw e;
      return null;
    }),
    'Bootstrap state changed',
  );
  reviewPlan(
    JSON.parse(
      await io.terraform(['show', '-json', planFile], 'infra/bootstrap'),
    ),
  );
  await writeFile(
    planFile + '.consumed',
    'Exact approval consumed before mutation\n',
    { flag: 'wx' },
  );
  if (destroy) {
    await assertNoActiveStateLock(io.aws, target, settings);
    assert(
      request.cleanupSha256 === digest(currentInventory) &&
        review.inventorySha256 === digest(currentInventory),
      'Exact reviewed versions/delete markers required',
    );
    assert.deepEqual(
      await inventory(),
      currentInventory,
      'Support inventory changed after review',
    );
    // Historical versions first per key; never expose old locks/state. Current lease last.
    const rows = supportDeletionOrder(currentInventory);
    const journal = {
      originalInventorySha256: removalBackup.inventorySha256,
      inventorySha256: review.inventorySha256,
      removed: [...priorRemoved],
      pending: null,
    };
    const saveJournal = () =>
      writeFile(
        path.join(directory, 'support-cleanup.journal.json'),
        encode(journal),
      );
    await saveJournal();
    for (const row of rows) {
      journal.pending = row;
      await saveJournal();
      await io.aws([
        's3api',
        'delete-object',
        ...common,
        '--key',
        row.key,
        '--version-id',
        row.version,
      ]);
      journal.removed.push(row);
      journal.pending = null;
      await saveJournal();
    }
    assert.deepEqual(
      await inventory(),
      [],
      'Unexpected support objects remain; no blanket cleanup',
    );
  }
  await io.terraform(
    ['apply', '-input=false', '-lock-timeout=10s', planFile],
    'infra/bootstrap',
  );
  if (destroy) {
    assert.equal(
      await io.aws(['s3api', 'head-bucket', ...common], { allowMissing: true }),
      undefined,
      'Support bucket absence not established',
    );
    assert.equal(
      await io.aws(
        ['iam', 'get-role', '--role-name', target.prefix + '-github-delivery'],
        { allowMissing: true },
      ),
      undefined,
      'Deployment role remains',
    );
    if (!settings.existingOidcProviderArn)
      assert.equal(
        await io.aws(
          [
            'iam',
            'get-open-id-connect-provider',
            '--open-id-connect-provider-arn',
            `arn:aws:iam::${target.accountId}:oidc-provider/token.actions.githubusercontent.com`,
          ],
          { allowMissing: true },
        ),
        undefined,
        'Owned OIDC provider remains',
      );
    const final = await json(bootstrapState);
    assert(
      final.resources.length === 0 &&
        Object.keys(final.outputs ?? {}).length === 0,
      'Bootstrap state still owns resources',
    );
    await writeFile(
      path.join(directory, 'removal.json'),
      encode({
        verified: true,
        sharedProviderPreserved: settings.existingOidcProviderArn,
        applicationStateSha256: removalBackup.stateSha256,
      }),
    );
  }
  console.log(
    destroy
      ? 'Owned support absence verified; local state/backups/history retained.'
      : 'Reviewed bootstrap saved plan applied; no application deployed.',
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main().catch((error) => {
    console.error(safeSessionFailure(error));
    console.error(
      processingDiagnostic(error, 'controller', process.env).message.replace(
        /\b\d{12}\b/g,
        '[ACCOUNT]',
      ),
    );
    process.exitCode = 1;
  });
