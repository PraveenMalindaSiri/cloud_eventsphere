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
import { sourcePathAllowed } from './source-policy.mjs';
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
  checkpointSession,
  inspectBundle,
  restoreBundle,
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
  'ci-source-read',
  'frozen-authentication',
  'frozen-support',
  'state-read',
  'backend-init',
  'state-pull',
  'dependency-install',
  'application-plan',
  'checkpoint',
  'shared-backend-connection',
  'frozen-source-restore',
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
export function redactTerraformStderr(value, parent, target, settings) {
  // eslint-disable-next-line no-control-regex -- Deliberately strip terminal escapes.
  let text = String(value ?? '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
  const secrets = Object.entries(parent)
    .filter(([key]) =>
      /TOKEN|SECRET|PASSWORD|CREDENTIAL|ACCESS_KEY|COOKIE|AUTHORIZATION/i.test(
        key,
      ),
    )
    .map(([, value]) => value)
    .concat(target.accountId, settings?.lineage)
    .filter((value) => typeof value === 'string' && value.length >= 4)
    .sort((a, b) => b.length - a.length);
  for (const secret of secrets)
    for (const representation of [
      secret,
      encodeURIComponent(secret),
      JSON.stringify(secret).slice(1, -1),
    ])
      text = text.split(representation).join('[REDACTED]');
  // State/plan JSON is never a diagnostic payload, even if echoed on stderr.
  if (
    /"(?:resources|outputs|lineage|serial|planned_values|resource_changes|prior_state|access_key|secret_key)"\s*:/.test(
      text,
    )
  )
    return '[REDACTED_STRUCTURED_CONTENT]';
  text = text
    .replace(/-----BEGIN [\s\S]*?-----END [^-]+-----/g, '[REDACTED_KEY]')
    .replace(/https?:\/\/[^\s<>"']+/gi, '[REDACTED_URL]')
    .replace(
      /(?:AKIA|ASIA)[A-Z0-9]{16}|(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]+|eyJ[A-Za-z0-9_.-]+/g,
      '[REDACTED_TOKEN]',
    )
    .replace(
      /(?:authorization|password|secret|token|credential)\s*[:=]\s*[^\r\n,]+/gi,
      '[REDACTED_FIELD]',
    )
    .replace(/[A-Za-z0-9+/=_-]{40,}/g, '[REDACTED_VALUE]')
    // eslint-disable-next-line no-control-regex -- Discard non-printing stderr bytes.
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
  const bounded = Buffer.from(text);
  return new TextDecoder().decode(bounded.subarray(0, 16384), { stream: true });
}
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
      if (program === 'terraform') {
        // Retain only bounded stderr/status, never stdout, args or exception text.
        let local,
          localSaved = false;
        try {
          const diagnostic = {
            version: 1,
            command:
              args.includes('pull') && args.includes('state')
                ? 'state-pull'
                : 'terraform',
            exitStatus: Number.isInteger(error.code) ? error.code : null,
            signal: ['SIGTERM', 'SIGKILL', 'SIGABRT'].includes(error.signal)
              ? error.signal
              : null,
            stderr: redactTerraformStderr(
              error.stderr,
              parent,
              target,
              settings,
            ),
          };
          const bytes = Buffer.from(encode(diagnostic)),
            hash = sha256(bytes);
          local = `.local/aws-session/diagnostics/${hash}.json`;
          await writeInside(root, local, bytes);
          localSaved = true;
          if (mode === 'github') {
            assert(
              verifiedIdentity,
              'Verify runner identity before diagnostic upload',
            );
            const id = sessionId(
              `run-${parent.GITHUB_RUN_ID}-${parent.GITHUB_RUN_ATTEMPT}`,
            );
            const key = `sessions/${id}/diagnostics/${hash}.json`;
            await putPrivate(aws, target, settings, root, key, bytes);
            console.error(`Session diagnostic: ${key}`);
          } else console.error(`Session diagnostic: ${local}`);
        } catch {
          console.error(
            localSaved
              ? `Session diagnostic storage failed; local reference: ${local}`
              : 'Session diagnostic storage failed; no private reference available',
          );
        }
      }
      throw failure;
    }
  }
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
  return { env, run, aws, terraform };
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
async function loadSession(root, id, target, settings, io) {
  sessionId(id);
  const pointer = JSON.parse(
    (
      await getPrivate(
        io.aws,
        target,
        settings,
        root,
        `sessions/${id}/latest.json`,
      )
    ).toString(),
  );
  assert(
    pointer.id === id && /^[a-f0-9]{64}$/.test(pointer.sha256),
    'Invalid private session pointer',
  );
  const bytes = await getPrivate(
    io.aws,
    target,
    settings,
    root,
    `sessions/${id}/checkpoints/${pointer.sha256}.zip`,
  );
  const inspected = inspectBundle(bytes, pointer.sha256, target, settings);
  assert(
    inspected.record.id === id &&
      digest(inspected.record) === pointer.recordSha256,
    'Session record identity changed',
  );
  return inspected;
}
async function github(settings, route, token, binary = false) {
  const phase = route.includes('/artifacts')
    ? 'ci-artifact-read'
    : route.includes('/zipball/')
      ? 'ci-source-read'
      : 'ci-metadata-read';
  return sessionPhase(phase, async () =>
    githubRead(settings, route, token, binary),
  );
}
async function githubRead(settings, route, token, binary = false) {
  assert(token, 'Read-only GitHub token required for CI/source selection');
  assert(
    route.startsWith(`/repos/${settings.repository}/`),
    'Foreign GitHub request',
  );
  const response = await fetch('https://api.github.com' + route, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) {
    const error = new Error('GitHub read failed; no deployment approved');
    failureDetails.set(error, {
      reason: [401, 403].includes(response.status)
        ? 'github-access-denied'
        : 'github-read-failed',
    });
    throw error;
  }
  return binary
    ? new Uint8Array(await response.arrayBuffer())
    : response.json();
}
export async function selectedSource(
  settings,
  reference,
  token,
  request = github,
) {
  assert(
    /^[1-9]\d{0,19}:[1-9]\d{0,3}$/.test(reference),
    'Select CI run-id:attempt',
  );
  const [id, attempt] = reference.split(':');
  const run = await request(
    settings,
    `/repos/${settings.repository}/actions/runs/${id}/attempts/${attempt}`,
    token,
  );
  // Validate identity before accepting any artifact or source; checkedCi also binds the summary.
  assert(
    run.event === 'push' &&
      run.head_branch === 'main' &&
      run.conclusion === 'success' &&
      run.path === '.github/workflows/ci.yml',
    'Trusted main-push CI required',
  );
  assert(
    run.repository?.id.toString() === settings.repositoryId &&
      run.head_repository?.id.toString() === settings.repositoryId,
    'Foreign CI',
  );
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
  const sourceArchive = await request(
    settings,
    `/repos/${settings.repository}/zipball/${revision}`,
    token,
    true,
  );
  const source = Object.create(null);
  // GitHub zipball includes a single generated top-level folder and directory entries.
  const sourceEntries = safeUnzip(sourceArchive, () => true);
  const top = new Set(
    Object.keys(sourceEntries).map((name) => name.split('/')[0]),
  );
  assert(top.size === 1, 'Ambiguous source archive root');
  for (const [name, bytes] of Object.entries(sourceEntries)) {
    const member = name.slice(name.indexOf('/') + 1);
    if (sourcePathAllowed(member)) source[member] = bytes;
  }
  for (const required of [
    '.github/workflows/aws-session.yml',
    'scripts/aws-session.mjs',
    'infra/bootstrap/main.tf',
  ])
    assert(
      source[required],
      'Selected CI revision predates this delivery implementation',
    );
  for (const [name, bytes] of Object.entries(files))
    if (name !== 'ci-lambda-summary.json') source[name] = bytes;
  return {
    source,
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
async function appCommand(root, command, mode, parent) {
  const text = await execute(
    process.execPath,
    [
      path.join(root, 'scripts/aws-deploy.mjs'),
      command,
      '--output-dir',
      workPath,
    ],
    {
      cwd: root,
      env: { ...parent, EVENTSPHERE_AUTH_MODE: mode },
      windowsHide: true,
      timeout: 7500000,
      maxBuffer: 32 * 1024 * 1024,
    },
  ).catch(() => {
    throw new Error(
      `Guarded ${command} failed; private checkpoint retained. Prepare a fresh plan after any partial mutation.`,
    );
  });
  return text.stdout;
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
) {
  const isPlan = request.operation === 'plan';
  assert(
    ['plan', 'apply', 'destroy-plan', 'destroy'].includes(request.operation),
    'Unknown delivery operation',
  );
  sessionId(operationId);
  await writeInside(root, '.local/aws-session/restored/.guard', '');
  const restored = path.join(root, '.local/aws-session/restored', operationId);
  await mkdir(path.dirname(restored), { recursive: true });
  let record;
  if (isPlan) {
    const selected = await sessionPhase('ci-selection', () =>
      selectedSource(settings, request.reference, parent.GH_TOKEN),
    );
    await sessionPhase('frozen-source-restore', async () => {
      await mkdir(restored);
      for (const [name, bytes] of Object.entries(selected.source))
        await writeInside(restored, name, bytes);
    });
    record = {
      version: 1,
      id: operationId,
      operation: 'apply',
      target,
      settings,
      revision: selected.revision,
      ci: selected.ci,
      status: 'preparing',
    };
    // Preserve the existing deployment marker and publication history for an update/recovery.
    const active = await io.aws(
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
    if (active) {
      const current = JSON.parse(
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
      if (current.status !== 'removed') {
        const prior = await loadSession(root, current.id, target, settings, io);
        for (const [name, bytes] of Object.entries(prior.files)) {
          if (name === 'runtime/deployment-review.json')
            await writeInside(
              restored,
              '.local/aws/deployment-review.json',
              bytes,
            );
          else if (/^runtime\/work\/frontend-/.test(name))
            await writeInside(restored, workPath + '/' + name.slice(13), bytes);
        }
      }
    }
  } else {
    const inspected = await loadSession(
      root,
      request.reference,
      target,
      settings,
      io,
    );
    await restoreBundle(restored, inspected);
    record = inspected.record;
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
        'A deployed or interrupted session is required for removal review',
      );
      record = removalSession(record, operationId);
    }
  }
  await writeInside(restored, '.local/aws/target.json', encode(target));
  await writeInside(restored, '.local/aws/session.json', encode(settings));
  if (mode === 'local') {
    // Only local operator mode uses private profile files, never the runner mode.
    for (const name of ['credentials', 'config'])
      await copyFile(
        path.join(root, '.local/aws', name),
        path.join(restored, '.local/aws', name),
      );
  }
  const frozen = await sessionPhase('runner-environment', async () =>
    operations(restored, target, settings, mode, parent),
  );
  await sessionPhase('frozen-authentication', () =>
    authenticate(restored, target, settings, mode, frozen),
  );
  await sessionPhase('frozen-support', () =>
    supportReady(restored, target, settings, frozen),
  );
  const currentState = await connect(restored, target, settings, frozen);
  // Install from the frozen source; never rebuild the accepted backend ZIPs.
  const npmCli = process.env.npm_execpath;
  assert(npmCli, 'Invoke through npm run aws:session');
  await sessionPhase('dependency-install', () =>
    frozen.run(process.execPath, [npmCli, 'ci'], {
      env: awsEnvironment(parent, restored, target),
    }),
  );
  await writeInside(restored, '.local/aws-session/active.json', encode(record));
  try {
    if (isPlan || request.operation === 'destroy-plan') {
      if (request.operation === 'destroy-plan') {
        // A new removal plan replaces only the old removal plan in this fresh restored workspace.
        const old = path.join(restored, workPath, 'destroy.tfplan');
        try {
          await access(old);
          throw new Error(
            'Removal plan already exists; use the deployed apply session for a fresh removal review',
          );
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      }
      await sessionPhase('application-plan', () =>
        appCommand(restored, isPlan ? 'plan' : 'destroy-plan', mode, parent),
      );
      const review = await json(
        path.join(
          restored,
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
      });
    } else {
      assert(
        record.operation === request.operation,
        'Wrong referenced plan operation',
      );
      assertSessionApproval(
        record,
        request,
        stateIdentity(currentState, settings.lineage),
      );
      record.status = request.operation === 'apply' ? 'applying' : 'destroying';
      await writeInside(
        restored,
        '.local/aws-session/active.json',
        encode(record),
      );
      await sessionPhase('checkpoint', () =>
        checkpointSession(restored, frozen.aws),
      );
      if (request.operation === 'apply')
        await putPrivate(
          frozen.aws,
          target,
          settings,
          restored,
          'sessions/deployment.json',
          Buffer.from(encode({ id: record.id, revision: record.revision })),
        );
      const review = await json(
        path.join(
          restored,
          workPath,
          request.operation === 'apply'
            ? 'apply.tfplan.json'
            : 'destroy.tfplan.json',
        ),
      );
      assert(
        review.planSha256 === record.planSha256 &&
          review.fingerprint === record.fingerprint,
        'Plan review binding changed',
      );
      await writeInside(
        restored,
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
      await appCommand(restored, request.operation, mode, parent);
      if (request.operation === 'apply') {
        record.status = 'publication-incomplete';
        await writeInside(
          restored,
          '.local/aws-session/active.json',
          encode(record),
        );
        await checkpointSession(restored, frozen.aws);
        await appCommand(restored, 'frontend:publish', mode, parent);
        const output = JSON.parse(await frozen.terraform(['output', '-json']));
        const out = Object.fromEntries(
          Object.entries(output).map(([key, value]) => [key, value.value]),
        );
        assertAwsOutputs(out, target);
        record.checks = await boundedChecks(out);
        record.publicUrl = out.frontend_origin;
        record.status = 'deployed';
      } else {
        const state = JSON.parse(await frozen.terraform(['state', 'pull']));
        assert(
          state.resources.length === 0 &&
            Object.keys(state.outputs ?? {}).length === 0,
          'Removal state not empty',
        );
        record.emptyState = stateIdentity(state, settings.lineage);
        record.status = 'removed';
        await putPrivate(
          frozen.aws,
          target,
          settings,
          restored,
          'sessions/deployment.json',
          Buffer.from(encode({ id: record.id, status: 'removed' })),
        );
      }
    }
  } catch (error) {
    if (record.status === 'applying') record.status = 'apply-interrupted';
    else if (record.status === 'destroying')
      record.status = 'destroy-interrupted';
    throw error;
  } finally {
    await writeInside(
      restored,
      '.local/aws-session/active.json',
      encode(record),
    );
    await checkpointSession(restored, frozen.aws);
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
  if (command === 'configure') {
    assert(
      process.env.GITHUB_ACTIONS === 'true' &&
        process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
        process.env.GITHUB_REF === 'refs/heads/main',
      'Dispatch only from main',
    );
    const target = targetConfig(JSON.parse(process.env.EVENTSPHERE_TARGET));
    const settings = sessionSettings(
      JSON.parse(process.env.EVENTSPHERE_SESSION),
      target,
    );
    assert(
      process.env.GITHUB_REPOSITORY === settings.repository &&
        process.env.GITHUB_REPOSITORY_ID === settings.repositoryId &&
        process.env.GITHUB_REPOSITORY_OWNER_ID === settings.ownerId,
      'GitHub setup identity mismatch',
    );
    await writeInside(root, '.local/aws/target.json', encode(target));
    await writeInside(root, '.local/aws/session.json', encode(settings));
    await writeFile(
      process.env.GITHUB_OUTPUT,
      `region=${target.region}\nrole=${settings.deploymentRoleArn}\naccount=${target.accountId}\n`,
      { flag: 'a' },
    );
    return;
  }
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
  if (command === 'inspect' || command === 'recover') {
    assert.equal(mode, 'local', 'Private plan inspection is laptop-only');
    const input = await json(
      path.join(root, '.local/aws/session-request.json'),
    );
    const inspected = await loadSession(
      root,
      input.reference,
      target,
      settings,
      io,
    );
    const relative = `.local/aws-session/${command === 'recover' ? 'recovered' : 'inspected'}/${sessionId(input.reference)}-${Date.now()}`;
    await writeInside(
      root,
      relative.split('/').slice(0, -1).join('/') + '/.guard',
      '',
    );
    const destination = path.join(root, relative);
    await mkdir(path.dirname(destination), { recursive: true });
    await restoreBundle(destination, inspected);
    if (command === 'recover') {
      for (const name of ['credentials', 'config'])
        await writeInside(
          destination,
          '.local/aws/' + name,
          await readFile(path.join(root, '.local/aws', name)),
        );
      const local = operations(destination, target, settings, 'local');
      await authenticate(destination, target, settings, 'local', local);
      await supportReady(destination, target, settings, local);
      await connect(destination, target, settings, local);
      console.log(
        `Frozen local recovery workspace connected: ${relative}. No apply, build, seed or user mutation performed.`,
      );
      return;
    }
    const name =
      inspected.record.operation === 'destroy'
        ? 'destroy.tfplan'
        : 'apply.tfplan';
    const plan = await io.terraform([
      'show',
      '-json',
      path.join(destination, workPath, name),
    ]);
    await writeInside(
      destination,
      '.local/aws-session/work/saved-plan-review.json',
      plan,
    );
    console.log(
      `Private frozen source, saved plan and complete plan JSON restored: ${relative}. Review locally; no approval generated.`,
    );
    return;
  }
  assert.equal(command, 'run', 'Unknown session command');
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
      const latest = JSON.parse(
        (
          await getPrivate(
            io.aws,
            target,
            settings,
            root,
            'application/terraform.tfstate',
          )
        ).toString(),
      );
      assert.equal(
        digest(latest),
        removalBackup.stateSha256,
        'Latest empty state changed since backup',
      );
    } else
      assert(
        priorRemoved.some((r) => r.key === 'application/terraform.tfstate'),
        'Missing state without a reviewed cleanup journal',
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
    process.exitCode = 1;
  });
