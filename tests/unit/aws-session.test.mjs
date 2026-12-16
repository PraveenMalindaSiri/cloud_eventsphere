import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  readdir,
  copyFile,
  unlink,
  access,
  writeFile,
} from 'node:fs/promises';
import { zipSync } from 'fflate';
import {
  targetConfig,
  awsEnvironment,
  providerAuthentication,
  awsAddresses,
  expectedName,
  verifyPartialRemoval,
} from '../../scripts/aws-safety.mjs';
import { digest, sha256 } from '../../scripts/frontend-safety.mjs';
import {
  sessionSettings,
  runnerCredentials,
  assertRunnerRole,
  backendConfig,
  assertBackend,
  stateIdentity,
  assertMigratedState,
  assertStateUnchanged,
  assertSessionApproval,
  checkedCi,
  safeMember,
  safeUnzip,
  lambdaPaths,
  reviewedVersions,
  assertSupportBackup,
  remainingVersions,
  supportDeletionOrder,
  reconcileVersionJournal,
  stateKey,
  stateLockKey,
  workPath,
} from '../../scripts/session-safety.mjs';
import {
  bundleSession,
  inspectBundle,
  restoreBundle,
  bundleMemberAllowed,
  writeInside,
  checkpointSession,
  getPrivate,
} from '../../scripts/session-store.mjs';
import {
  selectedSource,
  boundedChecks,
  supportReady,
  assertNoActiveStateLock,
  removalSession,
  operatorCommand,
  deliver,
  sessionPhase,
  safeSessionFailure,
  operations,
  appCommand,
} from '../../scripts/aws-session.mjs';
import { runAwsInfra, safeInfraFailure } from '../../scripts/aws-deploy.mjs';
import {
  redactTerraformStderr,
  processingDiagnostic,
} from '../../scripts/session-diagnostics.mjs';
import { sourcePathAllowed } from '../../scripts/source-policy.mjs';

const target = targetConfig({
  accountId: '123456789012',
  region: 'eu-west-1',
  prefix: 'eventsphere-unit-pilot',
  reservedConcurrency: -1,
  personalAccountConfirmed: true,
});
const settings = sessionSettings(
  {
    repository: 'unit-owner/unit-repo',
    repositoryId: '23',
    ownerId: '17',
    subjectFormat: 'immutable',
    subjectVerified: true,
    oidcSubject: 'repo:unit-owner@17/unit-repo@23:ref:refs/heads/main',
    supportBucket: `${target.prefix}-${target.accountId}-${target.region}-session`,
    deploymentRoleArn: `arn:aws:iam::${target.accountId}:role/${target.prefix}-github-delivery`,
    existingOidcProviderArn: null,
    lineage: '11111111-2222-3333-4444-555555555555',
  },
  target,
);
const runner = {
  GITHUB_ACTIONS: 'true',
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_REPOSITORY: settings.repository,
  GITHUB_REPOSITORY_ID: settings.repositoryId,
  GITHUB_REPOSITORY_OWNER_ID: settings.ownerId,
  GITHUB_WORKFLOW_REF:
    settings.repository + '/.github/workflows/aws-session.yml@refs/heads/main',
  AWS_ACCESS_KEY_ID: 'ASIA' + 'A'.repeat(16),
  AWS_SECRET_ACCESS_KEY: 'S'.repeat(40),
  AWS_SESSION_TOKEN: 'T'.repeat(64),
  AWS_REGION: target.region,
};
const emptyState = {
  version: 4,
  lineage: settings.lineage,
  serial: 1103,
  resources: [],
  outputs: {},
};
function ciFixture() {
  const revision = 'a'.repeat(40);
  const files = Object.fromEntries(
    lambdaPaths.map((name) => [
      name,
      zipSync({ 'handler.cjs': Buffer.from('exports.handler = () => {};') }),
    ]),
  );
  const summary = {
    revision,
    event: 'push',
    runId: '101',
    runAttempt: '1',
    node: 'v26.13.1',
    npm: '12.2.3',
    lambdaTarget: 'nodejs24.x/x86_64',
    passed: [
      'npm ci',
      'npm run check',
      'npm run package:lambda',
      'npm run verify:lambda',
    ],
    files: lambdaPaths.map((p) => ({
      path: p,
      bytes: files[p].length,
      sha256: sha256(files[p]),
    })),
  };
  files['ci-lambda-summary.json'] = Buffer.from(JSON.stringify(summary));
  const run = {
    id: 101,
    run_attempt: 1,
    event: 'push',
    head_branch: 'main',
    status: 'completed',
    conclusion: 'success',
    head_sha: revision,
    path: '.github/workflows/ci.yml',
    repository: { id: 23, full_name: settings.repository },
    head_repository: { id: 23, full_name: settings.repository },
  };
  return { files, summary, run };
}
async function scratch(t) {
  const base = path.resolve('.local/verification');
  await mkdir(base, { recursive: true });
  const root = await mkdtemp(path.join(base, 'session-'));
  t.after(async () => {
    assert(root.startsWith(base + path.sep));
    await rm(root, { recursive: true, force: true });
  });
  return root;
}

test('session setup requires verified repository IDs, exact main subject, owned role/bucket and preserved lineage', () => {
  for (const change of [
    { subjectVerified: false },
    { repositoryId: 'guess' },
    { oidcSubject: settings.oidcSubject.replace('main', '*') },
    { oidcSubject: 'repo:unit-owner/unit-repo:pull_request' },
    { supportBucket: 'shared-bucket' },
    {
      deploymentRoleArn: settings.deploymentRoleArn.replace(
        'github-delivery',
        'administrator',
      ),
    },
    {
      existingOidcProviderArn:
        'arn:aws:iam::999999999999:oidc-provider/token.actions.githubusercontent.com',
    },
    { lineage: 'invented' },
    { extra: true },
  ])
    assert.throws(() => sessionSettings({ ...settings, ...change }, target));
  sessionSettings(
    {
      ...settings,
      subjectFormat: 'legacy',
      oidcSubject: 'repo:unit-owner/unit-repo:ref:refs/heads/main',
    },
    target,
  );
});
test('runner authentication accepts only complete temporary credentials in the exact manual repository context', () => {
  assert.equal(
    Object.keys(runnerCredentials(runner, target, settings)).length,
    3,
  );
  for (const change of [
    { AWS_ACCESS_KEY_ID: 'AKIA' + 'A'.repeat(16) },
    { AWS_SECRET_ACCESS_KEY: '' },
    { AWS_SESSION_TOKEN: undefined },
    { AWS_PROFILE: 'default' },
    { AWS_SHARED_CREDENTIALS_FILE: '/outside' },
    { AWS_ENDPOINT_URL_STS: 'http://outside' },
    { AWS_WEB_IDENTITY_TOKEN_FILE: '/outside' },
    { AWS_REGION: 'ap-south-1' },
    { GITHUB_EVENT_NAME: 'pull_request' },
    { GITHUB_REF: 'refs/heads/dev' },
    { GITHUB_REPOSITORY_ID: '999' },
    { GITHUB_WORKFLOW_REF: 'outside' },
  ])
    assert.throws(() =>
      runnerCredentials({ ...runner, ...change }, target, settings),
    );
});
test('auth environments keep local profiles isolated and runner credentials out of profile/config fallback', () => {
  assert.deepEqual(providerAuthentication('local'), {
    auth_mode: 'local',
    credentials_file: '../../.local/aws/credentials',
    config_file: '../../.local/aws/config',
  });
  assert.deepEqual(providerAuthentication('github'), {
    auth_mode: 'github',
    credentials_file: null,
    config_file: null,
  });
  assert.throws(() => providerAuthentication('automatic'));
  const parent = {
    ...runner,
    TF_CLI_ARGS: '-lock=false',
    HTTPS_PROXY: 'outside',
    NODE_OPTIONS: '--inspect',
  };
  const env = awsEnvironment(
    parent,
    path.resolve('.'),
    target,
    'github',
    settings,
  );
  assert.equal(env.AWS_ACCESS_KEY_ID, runner.AWS_ACCESS_KEY_ID);
  assert.equal(env.AWS_PROFILE, undefined);
  assert.equal(env.TF_CLI_ARGS, undefined);
  assert.equal(env.HTTPS_PROXY, undefined);
  assert.equal(env.NODE_OPTIONS, undefined);
  assert(
    env.AWS_CONFIG_FILE.endsWith(
      path.join('.local', 'aws', 'runner-empty-config'),
    ),
  );
  const local = awsEnvironment(parent, path.resolve('.'), target);
  assert.equal(local.AWS_ACCESS_KEY_ID, undefined);
  assert.equal(local.AWS_PROFILE, 'eventsphere-pilot');
  assert.throws(() => awsEnvironment({}, '.', target, 'automatic', settings));
});
test('STS target and assumed-role identity must both match dedicated delivery access', () => {
  const identity = {
    Account: target.accountId,
    Arn: `arn:aws:sts::${target.accountId}:assumed-role/${target.prefix}-github-delivery/eventsphere-101-1`,
  };
  assertRunnerRole(identity, target, settings);
  assert.throws(() =>
    assertRunnerRole(
      { ...identity, Account: '999999999999' },
      target,
      settings,
    ),
  );
  assert.throws(() =>
    assertRunnerRole(
      {
        ...identity,
        Arn: identity.Arn.replace('github-delivery', 'other-role'),
      },
      target,
      settings,
    ),
  );
});
test('shared backend pins one bucket/key/account and native locking; local/foreign/unlocked connections fail', () => {
  const good = {
    backend: { type: 's3', config: backendConfig(target, settings) },
  };
  assertBackend(good, target, settings);
  for (const change of [
    { bucket: 'foreign' },
    { key: 'other/state' },
    { use_lockfile: false },
    { encrypt: false },
    { allowed_account_ids: ['999999999999'] },
    { access_key: 'inline' },
    { endpoints: { s3: 'http://outside' } },
  ])
    assert.throws(() =>
      assertBackend(
        {
          backend: {
            type: 's3',
            config: { ...good.backend.config, ...change },
          },
        },
        target,
        settings,
      ),
    );
  assert.throws(() =>
    assertBackend({ backend: { type: 'local', config: {} } }, target, settings),
  );
});
test('state identity rejects another lineage, foreign resources and stale serial/content', () => {
  assertMigratedState(
    emptyState,
    { ...emptyState, serial: 1104 },
    settings.lineage,
  );
  assert.throws(() =>
    assertMigratedState(
      emptyState,
      { ...emptyState, serial: 1 },
      settings.lineage,
    ),
  );
  assert.throws(() =>
    assertMigratedState(
      emptyState,
      { ...emptyState, resources: [{}] },
      settings.lineage,
    ),
  );
  const before = stateIdentity(emptyState, settings.lineage, new Set());
  assertStateUnchanged(
    before,
    stateIdentity(structuredClone(emptyState), settings.lineage),
  );
  assert.throws(() =>
    stateIdentity({ ...emptyState, lineage: 'foreign' }, settings.lineage),
  );
  assert.throws(() =>
    stateIdentity(
      {
        ...emptyState,
        resources: [
          { mode: 'managed', type: 'aws_s3_bucket', name: 'outside' },
        ],
      },
      settings.lineage,
      new Set(),
    ),
  );
  assert.throws(() =>
    assertStateUnchanged(
      before,
      stateIdentity({ ...emptyState, serial: 1104 }, settings.lineage),
    ),
  );
});
test('apply approval binds actual plan/fingerprint/target/state, rejects expiry, replay and changed cleanup', () => {
  const now = 100000000;
  const record = {
    status: 'planned',
    operation: 'apply',
    createdAt: now,
    expiresAt: now + 86400000,
    state: stateIdentity(emptyState, settings.lineage),
    planSha256: 'a'.repeat(64),
    fingerprint: 'b'.repeat(64),
    target,
  };
  const input = {
    planSha256: record.planSha256,
    fingerprint: record.fingerprint,
    targetConfirmation: `${target.accountId}/${target.region}/${target.prefix}`,
  };
  assertSessionApproval(record, input, record.state, now);
  for (const change of [
    { status: 'applying' },
    { createdAt: now + 1 },
    { expiresAt: now - 1 },
    { planSha256: 'c'.repeat(64) },
    { fingerprint: 'c'.repeat(64) },
    { state: { ...record.state, serial: 1104 } },
  ])
    assert.throws(() =>
      assertSessionApproval({ ...record, ...change }, input, record.state, now),
    );
  assert.throws(() =>
    assertSessionApproval(
      record,
      { ...input, targetConfirmation: 'other' },
      record.state,
      now,
    ),
  );
  assert.throws(() =>
    assertSessionApproval(
      { ...record, operation: 'destroy', cleanupSha256: 'c'.repeat(64) },
      input,
      record.state,
      now,
    ),
  );
});
test('CI package binding rejects PR/fork/wrong workflow, foreign bytes, missing packages and wrong run attempt', () => {
  const { run, summary, files } = ciFixture();
  assert.equal(checkedCi(run, summary, files, settings, '101:1'), run.head_sha);
  for (const change of [
    { event: 'pull_request' },
    { head_branch: 'dev' },
    { conclusion: 'failure' },
    { path: '.github/workflows/aws-session.yml' },
    { head_repository: { id: 999, full_name: 'foreign/repo' } },
    { run_attempt: 2 },
  ])
    assert.throws(() =>
      checkedCi({ ...run, ...change }, summary, files, settings, '101:1'),
    );
  assert.throws(() =>
    checkedCi(
      run,
      { ...summary, revision: 'b'.repeat(40) },
      files,
      settings,
      '101:1',
    ),
  );
  assert.throws(() =>
    checkedCi(
      run,
      summary,
      { ...files, [lambdaPaths[0]]: Buffer.from('changed') },
      settings,
      '101:1',
    ),
  );
  const missing = { ...files };
  delete missing[lambdaPaths[0]];
  assert.throws(() => checkedCi(run, summary, missing, settings, '101:1'));
});
test('archive extraction rejects traversal, hidden/private additions and decompression excess; directories are harmless', () => {
  for (const name of [
    '../README.md',
    '/README.md',
    'C:/file',
    'x\\file',
    'x/../../file',
    '__proto__/x',
  ])
    assert(!safeMember(name));
  assert.throws(() =>
    safeUnzip(zipSync({ '../README.md': Buffer.from('bad') }), () => true),
  );
  assert.throws(() =>
    safeUnzip(zipSync({ outside: Buffer.from('bad') }), () => false),
  );
  assert.throws(() =>
    safeUnzip(zipSync({ large: Buffer.alloc(10000) }), () => true, 1000),
  );
  assert.deepEqual(
    Object.keys(
      safeUnzip(
        zipSync({ 'root/': new Uint8Array(), 'root/file': Buffer.from('ok') }),
        () => true,
      ),
    ),
    ['root/file'],
  );
  for (const name of [
    'source/.local/aws/credentials',
    'source/infra/aws/terraform.tfstate',
    'runtime/approval.json',
    'runtime/work/credentials',
    'source/.github/workflows/foreign.yml',
  ])
    assert(!bundleMemberAllowed(name));
});
test('source selection uses injected GitHub reads and rejects expired packages and revisions predating delivery', async () => {
  const { run, summary, files } = ciFixture();
  let expired = false,
    missingSource = false;
  const request = async (_settings, route) => {
    if (route.includes('/attempts/')) return run;
    if (route.includes('/artifacts?'))
      return {
        total_count: 1,
        artifacts: [{ id: 7, name: `lambda-${run.head_sha}-101-1`, expired }],
      };
    if (route.includes('/artifacts/7/zip')) return zipSync(files);
    if (route.includes('/zipball/'))
      return zipSync(
        Object.fromEntries(
          (missingSource
            ? ['README.md']
            : [
                '.github/workflows/aws-session.yml',
                'scripts/aws-session.mjs',
                'infra/bootstrap/main.tf',
              ]
          ).map((name) => ['root/' + name, Buffer.from('fixture')]),
        ),
      );
    assert.fail(route);
  };
  const selected = await selectedSource(
    settings,
    '101:1',
    'fixture-read-token',
    request,
  );
  assert.equal(selected.revision, summary.revision);
  expired = true;
  await assert.rejects(
    selectedSource(settings, '101:1', 'fixture-read-token', request),
    /expired/,
  );
  expired = false;
  missingSource = true;
  await assert.rejects(
    selectedSource(settings, '101:1', 'fixture-read-token', request),
    /predates/,
  );
});
test('private checkpoint round-trip preserves exact source, plans, marker and history without credential/cache files', async (t) => {
  const root = await scratch(t);
  for (const name of [
    '.github/workflows/aws-session.yml',
    'scripts/aws-session.mjs',
    'scripts/session-safety.mjs',
    'README.md',
  ])
    await writeInside(root, name, 'fixture');
  for (const name of lambdaPaths)
    await writeInside(
      root,
      name,
      zipSync({ 'handler.cjs': Buffer.from('fixture') }),
    );
  await writeInside(
    root,
    '.local/aws/credentials',
    'PRIVATE_MUST_NOT_ENTER_BUNDLE',
  );
  await writeInside(
    root,
    'infra/aws/terraform.tfstate',
    'PRIVATE_STATE_MUST_NOT_ENTER_BUNDLE',
  );
  await writeInside(
    root,
    '.local/aws-session/work/apply.tfplan',
    'frozen-plan-bytes',
  );
  await writeInside(root, '.local/aws/deployment-review.json', '{}');
  const record = {
    id: 'run-101-1',
    status: 'planned',
    target,
    settings,
    revision: 'a'.repeat(40),
  };
  const bytes = await bundleSession(root, record);
  const inspected = inspectBundle(bytes, sha256(bytes), target, settings);
  assert.equal(
    Buffer.from(inspected.files['runtime/work/apply.tfplan']).toString(),
    'frozen-plan-bytes',
  );
  assert(
    !Object.keys(inspected.files).some((n) =>
      /credential|terraform\.tfstate/.test(n),
    ),
  );
  const restored = path.join(root, 'restored');
  await restoreBundle(restored, inspected);
  assert.equal(
    await readFile(
      path.join(restored, '.local/aws-session/work/apply.tfplan'),
      'utf8',
    ),
    'frozen-plan-bytes',
  );
  assert.throws(() => inspectBundle(bytes, 'f'.repeat(64), target, settings));
  assert.throws(() =>
    inspectBundle(
      bytes,
      sha256(bytes),
      { ...target, accountId: '999999999999' },
      settings,
    ),
  );
  await writeInside(
    root,
    '.local/aws-session/active.json',
    JSON.stringify(record),
  );
  const puts = [];
  await checkpointSession(root, async (args) => {
    puts.push(args);
    return {};
  });
  assert.equal(puts.length, 2);
  assert(
    puts[0].includes('--expected-bucket-owner') && puts[0].includes('AES256'),
  );
  assert(puts[1][puts[1].indexOf('--key') + 1].endsWith('/latest.json'));
});
test('support removal rejects live state, missing backup, unexpected versions and changed inventory', () => {
  const rows = reviewedVersions({
    Versions: [
      {
        Key: 'application/terraform.tfstate',
        VersionId: 'version1',
        IsLatest: true,
        Size: 4,
        ETag: 'etag',
      },
      {
        Key: 'sessions/operation-lock.json',
        VersionId: 'lease1',
        IsLatest: true,
        ETag: 'lease-etag',
      },
    ],
    DeleteMarkers: [
      {
        Key: 'sessions/operation-lock.json',
        VersionId: 'marker1',
        IsLatest: false,
      },
    ],
  });
  const backup = {
    verified: true,
    inventorySha256: digest(rows),
    stateSha256: digest(emptyState),
    bootstrapStateSha256: 'a'.repeat(64),
    files: [{ file: 'state' }, { file: 'lease' }],
    leaseETag: 'lease-etag',
  };
  assertSupportBackup(rows, backup, emptyState, settings);
  assert.throws(() =>
    assertSupportBackup(
      rows,
      { ...backup, verified: false },
      emptyState,
      settings,
    ),
  );
  assert.throws(() =>
    assertSupportBackup(
      rows,
      backup,
      { ...emptyState, resources: [{}] },
      settings,
    ),
  );
  assert.throws(() =>
    assertSupportBackup([...rows, rows[0]], backup, emptyState, settings),
  );
  assert.throws(() =>
    reviewedVersions({
      Versions: [{ Key: 'foreign/keep.txt', VersionId: 'x' }],
    }),
  );
  assert.throws(() => reviewedVersions({ IsTruncated: true }));
});
test('bounded HTTP acceptance checks only owned pages, health and protected denial without accounts/data writes', async () => {
  const calls = [];
  const out = { frontend_origin: 'https://dunit.cloudfront.net' };
  const results = await boundedChecks(out, async (url, options) => {
    calls.push({ url, options });
    return {
      status: url.endsWith('/reservations') ? 401 : 200,
      body: { async cancel() {} },
      async json() {
        return { status: 'ok', service: url.split('/').at(-2) };
      },
    };
  });
  assert.equal(results.length, 10);
  assert(
    calls.every(
      (c) =>
        c.url.startsWith(out.frontend_origin) &&
        !c.options.method &&
        c.options.redirect === 'error',
    ),
  );
  await assert.rejects(
    boundedChecks(out, async () => ({ status: 500 })),
    /HTTPS/,
  );
});

test('interrupted support cleanup resumes only the exact backed versions accounted for in its journal', () => {
  const original = [
    {
      key: 'application/terraform.tfstate',
      version: 'one',
      marker: false,
      latest: true,
    },
    {
      key: 'sessions/operation-lock.json',
      version: 'two',
      marker: false,
      latest: true,
    },
  ];
  assert.deepEqual(remainingVersions(original, [original[0]]), [original[1]]);
  assert.throws(() =>
    remainingVersions(original, [{ key: 'foreign', version: 'one' }]),
  );
  assert.throws(() => remainingVersions(original, [original[0], original[0]]));
});

test('support readiness keeps HeadBucket owner-bound and writes the default-workspace backend only', async (t) => {
  const root = await scratch(t),
    calls = [];
  await supportReady(root, target, settings, {
    aws: async (args) => {
      calls.push(args);
      assert.equal(args[args.indexOf('--bucket') + 1], settings.supportBucket);
      assert.equal(
        args[args.indexOf('--expected-bucket-owner') + 1],
        target.accountId,
      );
      if (args[1] === 'head-bucket') {
        assert(!args.includes('--prefix'));
        return {};
      }
      if (args[1] === 'get-bucket-versioning') return { Status: 'Enabled' };
      if (args[1] === 'get-bucket-encryption')
        return {
          ServerSideEncryptionConfiguration: {
            Rules: [
              {
                ApplyServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' },
              },
            ],
          },
        };
      if (args[1] === 'get-public-access-block')
        return {
          PublicAccessBlockConfiguration: {
            BlockPublicAcls: true,
            IgnorePublicAcls: true,
            BlockPublicPolicy: true,
            RestrictPublicBuckets: true,
          },
        };
      if (args[1] === 'get-bucket-policy')
        return {
          Policy: JSON.stringify({
            Statement: [
              {
                Effect: 'Deny',
                Condition: { Bool: { 'aws:SecureTransport': 'false' } },
              },
            ],
          }),
        };
      assert.fail('Unexpected support call');
    },
  });
  assert.equal(calls.length, 5);
  assert.deepEqual(
    JSON.parse(await readFile(path.join(root, '.local/aws/backend.json'))),
    backendConfig(target, settings),
  );
});

test('normal Terraform lock history is backed up by exact version; active locks and foreign keys remain forbidden', async (t) => {
  const root = await scratch(t);
  const listing = {
    Versions: [
      {
        Key: 'application/terraform.tfstate',
        VersionId: 'state1',
        IsLatest: true,
        Size: 4,
        ETag: 'state-etag',
      },
      {
        Key: stateLockKey,
        VersionId: 'old-lock-1',
        IsLatest: false,
        Size: 15,
        ETag: 'old-etag',
      },
      {
        Key: 'sessions/operation-lock.json',
        VersionId: 'lease1',
        IsLatest: true,
        ETag: 'lease-etag',
      },
    ],
    DeleteMarkers: [
      { Key: stateLockKey, VersionId: 'unlock-marker-1', IsLatest: true },
    ],
  };
  const rows = reviewedVersions(listing);
  assert.equal(rows.length, 4);
  let gets = 0;
  const read = async (args) => {
    gets++;
    assert.equal(args[1], 'get-object');
    assert.equal(
      args[args.indexOf('--expected-bucket-owner') + 1],
      target.accountId,
    );
    assert.equal(args[args.indexOf('--key') + 1], stateLockKey);
    assert.equal(args[args.indexOf('--version-id') + 1], 'old-lock-1');
    const bytes = Buffer.from('{"ID":"old"}');
    await writeFile(args.at(-1), bytes);
    return {
      ServerSideEncryption: 'AES256',
      ChecksumSHA256: Buffer.from(sha256(bytes), 'hex').toString('base64'),
    };
  };
  assert.equal(
    (
      await getPrivate(read, target, settings, root, stateLockKey, 'old-lock-1')
    ).toString(),
    '{"ID":"old"}',
  );
  await assert.rejects(
    getPrivate(read, target, settings, root, stateLockKey),
    /approved prefixes/,
  );
  await assert.rejects(
    getPrivate(
      read,
      target,
      settings,
      root,
      stateLockKey + '.foreign',
      'old-lock-1',
    ),
    /approved prefixes/,
  );
  assert.equal(gets, 1);
  assert.throws(
    () =>
      reviewedVersions({
        Versions: [{ ...listing.Versions[1], IsLatest: true }],
      }),
    /Active/,
  );
  assert.throws(
    () =>
      reviewedVersions({
        DeleteMarkers: [{ Key: 'foreign/state.tflock', VersionId: 'x' }],
      }),
    /Unexpected/,
  );
  await assertNoActiveStateLock(
    async (args, options) => {
      assert.equal(args.at(-1), stateLockKey);
      assert(options.allowMissing);
      return undefined;
    },
    target,
    settings,
  );
  await assert.rejects(
    assertNoActiveStateLock(async () => ({}), target, settings),
    /Active/,
  );
  await assert.rejects(
    assertNoActiveStateLock(
      async () => {
        throw new Error('AccessDenied');
      },
      target,
      settings,
    ),
    /AccessDenied/,
  );
  const backup = {
    verified: true,
    inventorySha256: digest(rows),
    stateSha256: digest(emptyState),
    bootstrapStateSha256: 'a'.repeat(64),
    files: rows.filter((r) => !r.marker),
    leaseETag: 'lease-etag',
  };
  assertSupportBackup(rows, backup, emptyState, settings);
  assert.throws(() =>
    assertSupportBackup(
      [...rows, { ...rows[0], version: 'unreviewed-version' }],
      backup,
      emptyState,
      settings,
    ),
  );
  assert.throws(() =>
    remainingVersions(rows, [
      { key: stateLockKey, version: 'unreviewed-version' },
    ]),
  );
});

function firstApplyPlan() {
  const changes = [...awsAddresses].map((address) => {
    const [type, name] = address.split('.');
    const resource = {
        address,
        type,
        name,
        provider_name: 'registry.terraform.io/hashicorp/aws',
      },
      value = {};
    const named = expectedName(resource, target);
    if (named) value[named[0]] = named[1];
    if (type.startsWith('aws_s3_'))
      value.bucket = `${target.prefix}-${target.accountId}-${target.region}-web`;
    if (type === 'aws_s3_bucket') value.force_destroy = false;
    if (type === 'aws_cognito_user_pool_client') value.generate_secret = false;
    if (address === 'aws_dynamodb_table.reservations')
      value.global_secondary_index = [
        { name: 'pending-publication' },
        {
          name: 'attendee-by-created',
          projection_type: 'INCLUDE',
          non_key_attributes: ['eventId', 'quantity', 'status'],
          key_schema: [
            { attribute_name: 'attendeeSubject', key_type: 'HASH' },
            { attribute_name: 'createdAt', key_type: 'RANGE' },
          ],
        },
      ];
    if (type === 'aws_cloudfront_distribution')
      Object.assign(value, {
        retain_on_delete: false,
        wait_for_deployment: true,
        price_class: 'PriceClass_100',
        custom_error_response: [],
        aliases: [],
        ordered_cache_behavior: [
          {
            path_pattern: '/api/*',
            cache_policy_id: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad',
            origin_request_policy_id: 'b689b0a8-53d0-40ab-baf2-68738e2966ac',
            viewer_protocol_policy: 'https-only',
            function_association: [],
          },
        ],
      });
    return {
      ...resource,
      change: { actions: ['create'], before: null, after: value },
    };
  });
  return {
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
    prior_state: { values: { root_module: { resources: [] } } },
    resource_changes: changes,
  };
}
async function copyReviewedSource(root, relative = '') {
  for (const entry of await readdir(relative || '.', { withFileTypes: true })) {
    const member = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory() && sourcePathAllowed(member, true)) {
      await mkdir(path.join(root, member), { recursive: true });
      await copyReviewedSource(root, member);
    } else if (entry.isFile() && sourcePathAllowed(member))
      await copyFile(member, path.join(root, member));
  }
}

test('interrupted first apply restores its checkpoint and removes only actual partial owned state after a fresh exact approval', async (t) => {
  t.mock.method(console, 'log', () => {});
  const root = await scratch(t);
  await copyReviewedSource(root);
  for (const member of lambdaPaths)
    await writeInside(
      root,
      member,
      zipSync({ 'handler.cjs': Buffer.from('fixture') }),
    );
  const connectFixture = async (destination) => {
    await writeInside(
      destination,
      '.local/aws/target.json',
      JSON.stringify(target),
    );
    await writeInside(
      destination,
      '.local/aws/session.json',
      JSON.stringify(settings),
    );
    await writeInside(
      destination,
      '.local/aws/credentials',
      '[eventsphere-pilot]\naws_access_key_id=UNIT_ONLY\naws_secret_access_key=UNIT_ONLY\n',
    );
    await writeInside(
      destination,
      '.local/aws/config',
      `[profile eventsphere-pilot]\nregion=${target.region}\noutput=json\n`,
    );
    await writeInside(
      destination,
      'infra/aws/.terraform/terraform.tfstate',
      JSON.stringify({
        backend: { type: 's3', config: backendConfig(target, settings) },
      }),
    );
    await writeInside(
      destination,
      '.local/aws/backend-connection.json',
      JSON.stringify({ lineage: settings.lineage }),
    );
  };
  await connectFixture(root);
  const plan = firstApplyPlan(),
    originalBytes = Buffer.from('frozen-reviewed-first-apply-plan');
  const bucket = `${target.prefix}-${target.accountId}-${target.region}-web`;
  const actual = [
    [
      'aws_iam_role.catalogue',
      {
        id: target.prefix + '-catalogue',
        name: target.prefix + '-catalogue',
        arn: `arn:aws:iam::${target.accountId}:role/${target.prefix}-catalogue`,
      },
    ],
    [
      'aws_iam_role_policy.catalogue_logs',
      {
        id: 'fixture-role:catalogue-logs',
        name: 'catalogue-logs',
        role: target.prefix + '-catalogue',
      },
    ],
    [
      'aws_cloudwatch_log_group.catalogue',
      {
        id: '/aws/lambda/' + target.prefix + '-catalogue',
        name: '/aws/lambda/' + target.prefix + '-catalogue',
        arn: `arn:aws:logs:${target.region}:${target.accountId}:log-group:/aws/lambda/${target.prefix}-catalogue:*`,
      },
    ],
    [
      'aws_dynamodb_table.catalogue_events',
      {
        id: target.prefix + '-catalogue-events',
        name: target.prefix + '-catalogue-events',
        arn: `arn:aws:dynamodb:${target.region}:${target.accountId}:table/${target.prefix}-catalogue-events`,
      },
    ],
    [
      'aws_s3_bucket.frontend',
      { id: bucket, bucket, arn: 'arn:aws:s3:::' + bucket },
    ],
    [
      'aws_api_gateway_rest_api.catalogue',
      {
        id: 'unitpartialapi',
        name: target.prefix + '-catalogue',
        arn: `arn:aws:apigateway:${target.region}::/restapis/unitpartialapi`,
      },
    ],
  ].map(([address, attributes]) => {
    const [type, name] = address.split('.');
    return {
      mode: 'managed',
      type,
      name,
      provider: 'provider["registry.terraform.io/hashicorp/aws"]',
      instances: [{ schema_version: 0, attributes }],
    };
  });
  let state = structuredClone(emptyState),
    savedCheckpoint,
    applyCalls = 0,
    bucketObjects = [],
    removed = false;
  const calls = [];
  const missing = (code) => {
    const error = new Error('synthetic missing');
    error.stderr = `An error occurred (${code})`;
    throw error;
  };
  const execute = async (program, args, options) => {
    assert(
      !options.env.AWS_ACCESS_KEY_ID,
      'Only fixture local profile paths are used',
    );
    if (program === 'terraform') {
      const command = args[1];
      calls.push(['terraform', command, ...args.slice(2)]);
      if (command === 'state') return { stdout: JSON.stringify(state) };
      if (command === 'output')
        assert.fail('Incomplete deployment outputs must never be required');
      if (command === 'show') {
        const file = args[3];
        if (!file)
          return {
            stdout: JSON.stringify({
              values: { root_module: { resources: [] } },
            }),
          };
        if (file.endsWith('apply.tfplan'))
          return { stdout: JSON.stringify(plan) };
        return {
          stdout: JSON.stringify({
            ...plan,
            resource_changes: actual.map((row) => ({
              address: `${row.type}.${row.name}`,
              type: row.type,
              name: row.name,
              provider_name: 'registry.terraform.io/hashicorp/aws',
              change: {
                actions: ['delete'],
                before: row.instances[0].attributes,
                after: null,
              },
            })),
          }),
        };
      }
      if (command === 'plan') {
        await writeFile(
          args[args.indexOf('-out') + 1],
          args.includes('-destroy')
            ? 'frozen-partial-destroy-plan'
            : originalBytes,
        );
        return { stdout: '' };
      }
      if (command === 'apply') {
        applyCalls++;
        if (args.at(-1).endsWith('apply.tfplan')) {
          state = {
            ...emptyState,
            serial: 1108,
            resources: structuredClone(actual),
          };
          throw new Error('Synthetic first-apply interruption');
        }
        state = { ...emptyState, serial: 1115 };
        removed = true;
        return { stdout: '' };
      }
      assert.fail('Unexpected Terraform operation');
    }
    assert.equal(program, 'aws');
    const offset = args.findIndex((a) =>
      ['sts', 's3api', 'iam', 'logs', 'dynamodb', 'apigateway'].includes(a),
    );
    const request = args.slice(offset);
    calls.push(request);
    if (request[0] === 'sts')
      return { stdout: JSON.stringify({ Account: target.accountId }) };
    if (request[1] === 'put-object') {
      if (request[request.indexOf('--key') + 1].includes('/checkpoints/'))
        savedCheckpoint = await readFile(
          request[request.indexOf('--body') + 1],
        );
      return { stdout: '{}' };
    }
    if (request[0] === 's3api') {
      assert.equal(
        request[request.indexOf('--expected-bucket-owner') + 1],
        target.accountId,
      );
      assert.equal(request[request.indexOf('--bucket') + 1], bucket);
      if (!state.resources.length || removed) missing('NoSuchBucket');
      if (request[1] === 'get-bucket-versioning') return { stdout: '{}' };
      if (request[1] === 'list-objects-v2')
        return {
          stdout: JSON.stringify({
            IsTruncated: false,
            Contents: bucketObjects,
          }),
        };
      assert.fail('No unreviewed frontend deletion allowed');
    }
    assert(removed, 'Absence checks run after the reviewed destroy only');
    if (request[0] === 'logs') return { stdout: '{"logGroups":[]}' };
    missing('ResourceNotFoundException');
  };
  const invoke = (destination, command) =>
    runAwsInfra({
      root: destination,
      args: [command, '--output-dir', workPath],
      parent: {},
      execute,
    });
  const privateJson = async (destination, name) =>
    JSON.parse(await readFile(path.join(destination, name), 'utf8'));
  await invoke(root, 'plan');
  const review = await privateJson(root, workPath + '/apply.tfplan.json');
  assert.equal(review.summary.length, 91);
  const record = {
    id: 'run-201-1',
    operation: 'apply',
    revision: 'a'.repeat(40),
    target,
    settings,
    state: review.state,
    planSha256: review.planSha256,
    fingerprint: review.fingerprint,
    status: 'applying',
  };
  await writeInside(
    root,
    '.local/aws-session/active.json',
    JSON.stringify(record),
  );
  await writeInside(
    root,
    '.local/aws/approval.json',
    JSON.stringify({
      operation: 'apply',
      accountId: target.accountId,
      region: target.region,
      prefix: target.prefix,
      planSha256: review.planSha256,
      hostingScope: review.hostingScope,
    }),
  );
  await assert.rejects(invoke(root, 'apply'), /Terraform apply failed/);
  await assert.rejects(
    access(path.join(root, '.local/aws/deployment-review.json')),
  );
  assert.equal(state.resources.length, 6);
  assert.deepEqual(state.outputs, {});
  assert(savedCheckpoint);
  const restored = path.join(root, 'restored-runner');
  await restoreBundle(
    restored,
    inspectBundle(savedCheckpoint, sha256(savedCheckpoint), target, settings),
  );
  await connectFixture(restored);
  const removal = removalSession(
    { ...record, status: 'apply-interrupted' },
    'run-202-1',
  );
  await writeInside(
    restored,
    '.local/aws-session/active.json',
    JSON.stringify(removal),
  );
  bucketObjects = [{ Key: 'unreviewed-object' }];
  await assert.rejects(invoke(restored, 'destroy-plan'), /unreviewed frontend/);
  bucketObjects = [];
  const foreign = structuredClone(state);
  state.resources[0].instances[0].attributes.arn =
    'arn:aws:iam::999999999999:role/' + target.prefix + '-catalogue';
  await assert.rejects(invoke(restored, 'destroy-plan'), /ARN account/);
  state = foreign;
  await invoke(restored, 'destroy-plan');
  const destroy = await privateJson(
    restored,
    workPath + '/destroy.tfplan.json',
  );
  assert.equal(destroy.before.partial, true);
  assert.equal(destroy.before.resources.length, 6);
  assert.equal(destroy.summary.length, 6);
  assert.equal(destroy.before.originPlanSha256, review.planSha256);
  assert.deepEqual(destroy.frontendCleanup, []);
  assert.equal(applyCalls, 1, 'Preparing removal must not apply it');
  const request = {
    operation: 'destroy',
    accountId: target.accountId,
    region: target.region,
    prefix: target.prefix,
    planSha256: destroy.planSha256,
    frontendCleanupSha256: destroy.frontendCleanupSha256,
  };
  await writeInside(
    restored,
    '.local/aws-session/active.json',
    JSON.stringify({ ...removal, status: 'destroying' }),
  );
  await writeInside(
    restored,
    '.local/aws/approval.json',
    JSON.stringify({ ...request, planSha256: 'bad' }),
  );
  await assert.rejects(
    invoke(restored, 'destroy'),
    /Exact target\/plan approval/,
  );
  state.serial++;
  await assert.rejects(invoke(restored, 'destroy'), /State changed/);
  state.serial--;
  await writeInside(
    restored,
    '.local/aws/approval.json',
    JSON.stringify(request),
  );
  await writeInside(
    restored,
    workPath + '/apply.tfplan',
    'changed originating plan',
  );
  await assert.rejects(
    invoke(restored, 'destroy'),
    /Originating saved apply plan/,
  );
  await writeInside(restored, workPath + '/apply.tfplan', originalBytes);
  assert.equal(applyCalls, 1);
  await invoke(restored, 'destroy');
  assert.equal(applyCalls, 2);
  assert.deepEqual(state.resources, []);
  assert.deepEqual(state.outputs, {});
  assert((await privateJson(restored, workPath + '/removal.json')).verified);
  for (const operation of [
    'get-role',
    'get-role-policy',
    'describe-log-groups',
    'describe-table',
    'head-bucket',
    'get-rest-api',
  ])
    assert(
      calls.some((c) => c[1] === operation),
      operation,
    );
  assert(!calls.some((c) => c[1] === 'output' || c[1] === 'delete-object'));
  await assert.rejects(
    verifyPartialRemoval(destroy.before, target, async () => ({})),
    /remains/,
  );
  await assert.rejects(
    verifyPartialRemoval(destroy.before, target, async () => {
      throw new Error('AccessDenied');
    }),
    /AccessDenied/,
  );
});

test('reviewed current-version metadata controls ordering and rejects unsafe or legacy journals', () => {
  const rows = reviewedVersions({
    Versions: [
      { Key: stateKey, VersionId: 'z-historical', IsLatest: false },
      { Key: stateKey, VersionId: 'a-current', IsLatest: true },
      {
        Key: 'sessions/operation-lock.json',
        VersionId: 'a-lease',
        IsLatest: true,
      },
    ],
  });
  assert.equal(rows.find((row) => row.version === 'a-current').latest, true);
  const order = supportDeletionOrder(rows);
  assert.deepEqual(
    order.map((row) => row.version),
    ['z-historical', 'a-current', 'a-lease'],
  );
  assert.throws(
    () =>
      reviewedVersions({
        Versions: [{ Key: stateKey, VersionId: 'missing-flag' }],
      }),
    /metadata required/,
  );
  assert.throws(
    () =>
      reviewedVersions({
        Versions: [{ Key: stateKey, VersionId: 'old', IsLatest: false }],
      }),
    /exactly one current/,
  );
  assert.throws(
    () =>
      reviewedVersions({
        Versions: [
          { Key: stateKey, VersionId: 'one', IsLatest: true },
          { Key: stateKey, VersionId: 'two', IsLatest: true },
        ],
      }),
    /exactly one current/,
  );
  assert.throws(
    () =>
      reviewedVersions({
        Versions: [
          { Key: stateKey, VersionId: 'one', IsLatest: true },
          { Key: stateKey, VersionId: 'one', IsLatest: false },
        ],
      }),
    /Duplicate/,
  );
  assert.throws(
    () => remainingVersions(rows, [order[1]]),
    /before its reviewed history/,
  );
  assert.throws(
    () => remainingVersions(rows, [order[2]]),
    /final reviewed deletion/,
  );
  assert.throws(
    () => remainingVersions(rows, [{ ...order[0], latest: true }]),
    /metadata differs/,
  );
  assert.throws(
    () =>
      reconcileVersionJournal(rows, { removed: [], pending: order[1] }, rows),
    /next reviewed safe version/,
  );
  assert.throws(
    () => reconcileVersionJournal(rows, { removed: [], pending: order[0] }, []),
    /unaccounted missing/,
  );
});

async function supportCleanupFixture(
  t,
  focalKey,
  fault,
  { remoteState = emptyState, pulledState = remoteState } = {},
) {
  const root = await scratch(t),
    leaseKey = 'sessions/operation-lock.json';
  t.mock.method(console, 'log', () => {});
  await mkdir(path.join(root, 'infra/bootstrap'), { recursive: true });
  for (const name of (await readdir('infra/bootstrap')).filter(
    (name) => name.endsWith('.tf') || name === '.terraform.lock.hcl',
  ))
    await copyFile(
      path.join('infra/bootstrap', name),
      path.join(root, 'infra/bootstrap', name),
    );
  const addresses = [
    'aws_s3_bucket.session',
    'aws_s3_bucket_public_access_block.session',
    'aws_s3_bucket_ownership_controls.session',
    'aws_s3_bucket_versioning.session',
    'aws_s3_bucket_server_side_encryption_configuration.session',
    'aws_s3_bucket_policy.session',
    'aws_iam_role.delivery',
    'aws_iam_role_policy.delivery',
    'aws_iam_openid_connect_provider.github[0]',
  ];
  const bootstrapState = {
    ...emptyState,
    lineage: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    resources: addresses.map((address) => ({ address })),
    outputs: {},
  };
  const stateFile = '.local/aws/bootstrap/terraform.tfstate';
  await writeInside(root, stateFile, JSON.stringify(bootstrapState));
  await writeInside(
    root,
    '.local/aws/bootstrap/data/terraform.tfstate',
    JSON.stringify({
      backend: { type: 'local', config: { path: path.join(root, stateFile) } },
    }),
  );
  const oldApplication = {
    ...emptyState,
    serial: 1000,
    resources: [{ type: 'aws_dynamodb_table', name: 'catalogue_events' }],
  };
  const values = [
    {
      key: stateKey,
      version: 'z-old-application',
      seq: 1,
      body: JSON.stringify(oldApplication),
    },
    {
      key: stateKey,
      version: 'a-current-empty-application',
      seq: 3,
      body: JSON.stringify(remoteState),
    },
    {
      key: stateLockKey,
      version: 'z-old-native-lock',
      seq: 1,
      body: '{"ID":"historical-native-lock"}',
    },
    {
      key: stateLockKey,
      version: 'a-current-native-unlock',
      seq: 3,
      marker: true,
    },
    {
      key: 'sessions/run-101-1/latest.json',
      version: 'record-current',
      seq: 1,
      body: '{"id":"run-101-1"}',
    },
    {
      key: leaseKey,
      version: 'z-old-maintenance-lease',
      seq: 1,
      body: '{"reviewId":"previous"}',
    },
    {
      key: leaseKey,
      version: 'a-current-maintenance-lease',
      seq: 3,
      body: '{"operation":"support-removal","reviewId":"original"}',
      etag: 'reviewed-live-lease',
    },
  ].map((row) => ({
    ...row,
    marker: Boolean(row.marker),
    etag: row.etag ?? 'etag-' + row.version,
  }));
  const objects = new Map(
    values.map((row) => [row.key + '\0' + row.version, row]),
  );
  const current = (key) =>
    [...objects.values()]
      .filter((row) => row.key === key)
      .sort((a, b) => b.seq - a.seq)[0];
  const listing = () => {
    const result = { Versions: [], DeleteMarkers: [], IsTruncated: false };
    for (const row of objects.values()) {
      const item = {
        Key: row.key,
        VersionId: row.version,
        IsLatest: current(row.key) === row,
      };
      if (row.marker) result.DeleteMarkers.push(item);
      else
        result.Versions.push({
          ...item,
          Size: Buffer.byteLength(row.body),
          ETag: row.etag,
        });
    }
    return result;
  };
  const originalInventory = reviewedVersions(listing());
  const backupId = 'original',
    base = `.local/aws-session/backups/${backupId}`;
  const backup = {
    verified: true,
    inventory: originalInventory,
    inventorySha256: digest(originalInventory),
    stateSha256: digest(pulledState),
    bootstrapStateSha256: sha256(Buffer.from(JSON.stringify(bootstrapState))),
    files: [],
    leaseETag: 'reviewed-live-lease',
    target,
    settings,
  };
  await writeInside(
    root,
    base + '/application.tfstate',
    JSON.stringify(pulledState),
  );
  await writeInside(
    root,
    base + '/bootstrap.tfstate',
    JSON.stringify(bootstrapState),
  );
  for (const row of originalInventory.filter((row) => !row.marker)) {
    const data = Buffer.from(objects.get(row.key + '\0' + row.version).body);
    const file = base + '/objects/' + sha256(row.key + '\0' + row.version);
    await writeInside(root, file, data);
    backup.files.push({ ...row, file, sha256: sha256(data) });
  }
  await writeInside(root, base + '/backup.json', JSON.stringify(backup));
  let activeFault = fault,
    focalDeletions = 0,
    bootstrapApplies = 0,
    bucketRemoved = false;
  const deletions = [],
    observations = [],
    invocations = [];
  const observe = () => {
    const state = current(stateKey),
      lock = current(stateLockKey),
      lease = current(leaseKey);
    observations.push({
      liveLock: Boolean(lock && !lock.marker),
      nonemptyState: Boolean(
        state && !state.marker && JSON.parse(state.body).resources.length,
      ),
      leaseVersion: lease?.version,
      otherObjects: [...objects.values()].filter((row) => row.key !== leaseKey)
        .length,
    });
  };
  const io = {
    env: {
      AWS_SHARED_CREDENTIALS_FILE: 'unused-fixture-profile',
      AWS_CONFIG_FILE: 'unused-fixture-config',
    },
    aws: async (args, options = {}) => {
      invocations.push(args);
      if (args[0] === 'iam') {
        assert(bucketRemoved && options.allowMissing);
        return undefined;
      }
      assert.equal(args[0], 's3api');
      assert.equal(args[args.indexOf('--bucket') + 1], settings.supportBucket);
      assert.equal(
        args[args.indexOf('--expected-bucket-owner') + 1],
        target.accountId,
      );
      const key = args[args.indexOf('--key') + 1];
      if (args[1] === 'list-object-versions') return listing();
      if (args[1] === 'head-bucket') {
        assert(bucketRemoved);
        return undefined;
      }
      if (args[1] === 'head-object') {
        const row = current(key);
        return !row || row.marker
          ? undefined
          : { ETag: row.etag, VersionId: row.version };
      }
      if (args[1] === 'get-object') {
        const row = current(key);
        assert(row && !row.marker);
        const data = Buffer.from(row.body);
        await writeFile(args.at(-1), data);
        return {
          ServerSideEncryption: 'AES256',
          ChecksumSHA256: Buffer.from(sha256(data), 'hex').toString('base64'),
        };
      }
      assert.equal(
        args[1],
        'delete-object',
        'No bulk deletion or force-unlock',
      );
      assert(args.includes('--version-id'));
      const version = args[args.indexOf('--version-id') + 1];
      if (
        activeFault === 'before-next' &&
        key === focalKey &&
        focalDeletions === 1
      ) {
        activeFault = null;
        throw new Error('Injected interruption before next deletion');
      }
      assert(
        objects.delete(key + '\0' + version),
        'Only exact reviewed versions may be removed',
      );
      deletions.push({ key, version });
      if (key === focalKey) focalDeletions++;
      observe();
      if (
        activeFault === 'after-delete' &&
        key === focalKey &&
        focalDeletions === 1
      ) {
        activeFault = null;
        throw new Error('Injected lost deletion response');
      }
      return {};
    },
    terraform: async (args, infra) => {
      assert.equal(infra, 'infra/bootstrap');
      if (args[0] === 'plan') {
        assert(args.includes('-destroy'));
        const file = args.find((arg) => arg.startsWith('-out=')).slice(5);
        await writeFile(
          file,
          'frozen bootstrap removal ' + path.basename(path.dirname(file)),
        );
        return '';
      }
      if (args[0] === 'show')
        return JSON.stringify({
          variables: Object.fromEntries(
            Object.entries({
              account_id: target.accountId,
              region: target.region,
              prefix: target.prefix,
              support_bucket: settings.supportBucket,
              oidc_subject: settings.oidcSubject,
              existing_oidc_provider_arn: settings.existingOidcProviderArn,
            }).map(([key, value]) => [key, { value }]),
          ),
          resource_changes: addresses.map((address) => ({
            address,
            provider_name: 'registry.terraform.io/hashicorp/aws',
            change: { actions: ['delete'] },
          })),
        });
      assert.equal(args[0], 'apply');
      assert.equal(
        objects.size,
        0,
        'Bootstrap removal requires completed exact-version cleanup',
      );
      bootstrapApplies++;
      bucketRemoved = true;
      await writeInside(
        root,
        stateFile,
        JSON.stringify({
          ...bootstrapState,
          serial: 1104,
          resources: [],
          outputs: {},
        }),
      );
      return '';
    },
  };
  const request = async (value) =>
    writeInside(root, '.local/aws/session-request.json', JSON.stringify(value));
  const prepare = async (reviewId, previousReviewId) => {
    await request({ reviewId, backupId, previousReviewId });
    await operatorCommand('bootstrap-destroy-plan', root, target, settings, io);
    const review = JSON.parse(
      await readFile(
        path.join(
          root,
          `.local/aws/bootstrap/reviews/${reviewId}/destroy.tfplan.json`,
        ),
        'utf8',
      ),
    );
    return {
      reviewId,
      backupId,
      previousReviewId,
      planSha256: review.planSha256,
      fingerprint: review.fingerprint,
      cleanupSha256: review.inventorySha256,
      targetConfirmation: `${target.accountId}/${target.region}/${target.prefix}`,
    };
  };
  return {
    root,
    io,
    request,
    prepare,
    current,
    observations,
    deletions,
    invocations,
    originalInventory,
    objects,
    get bootstrapApplies() {
      return bootstrapApplies;
    },
  };
}

const cleanupChecks = [
  'account_id',
  'region',
  'prefix',
  'reserved_concurrency',
].map((name) => ({
  object_kind: 'var',
  config_addr: 'var.' + name,
  status: 'pass',
  objects: [],
}));
const originalCleanupState = { ...emptyState, check_results: cleanupChecks };
const pulledCleanupState = {
  ...originalCleanupState,
  check_results: [
    cleanupChecks[2],
    cleanupChecks[3],
    cleanupChecks[0],
    cleanupChecks[1],
  ],
};

test('actual cleanup preparation compares the reviewed original object, not reordered Terraform-pulled metadata', async (t) => {
  const fixture = await supportCleanupFixture(t, stateKey, undefined, {
    remoteState: originalCleanupState,
    pulledState: pulledCleanupState,
  });
  assert.notEqual(digest(originalCleanupState), digest(pulledCleanupState));
  const base = path.join(fixture.root, '.local/aws-session/backups/original');
  const before = await readFile(path.join(base, 'backup.json'));
  const files = JSON.parse(before).files;
  const hashes = await Promise.all(
    files.map(async (r) =>
      sha256(await readFile(path.join(fixture.root, r.file))),
    ),
  );
  const review = await fixture.prepare('exact-state-plan');
  assert(review.planSha256);
  assert.equal(review.cleanupSha256, digest(fixture.originalInventory));
  assert((await readFile(path.join(base, 'backup.json'))).equals(before));
  for (const [i, row] of files.entries())
    assert.equal(
      sha256(await readFile(path.join(fixture.root, row.file))),
      hashes[i],
    );
  assert.equal(fixture.bootstrapApplies, 0);
  assert.equal(fixture.deletions.length, 0);
  assert.equal(
    fixture.current('sessions/operation-lock.json').version,
    'a-current-maintenance-lease',
  );
});

for (const change of [
  'serial',
  'remote-metadata-order',
  'backup-bytes',
  'backup-version-metadata',
  'missing-current-backup',
  'head-version',
]) {
  test(`actual cleanup preparation rejects ${change} with reordered pulled metadata`, async (t) => {
    const fixture = await supportCleanupFixture(t, stateKey, undefined, {
      remoteState: originalCleanupState,
      pulledState: pulledCleanupState,
    });
    const manifest = path.join(
      fixture.root,
      '.local/aws-session/backups/original/backup.json',
    );
    const backup = JSON.parse(await readFile(manifest));
    const row = backup.files.find((r) => r.key === stateKey && r.latest);
    let expected;
    if (change === 'serial' || change === 'remote-metadata-order') {
      const current = fixture.current(stateKey);
      const changed =
        change === 'serial'
          ? { ...originalCleanupState, serial: 1104 }
          : pulledCleanupState;
      const bytes = JSON.stringify(changed);
      assert.equal(
        Buffer.byteLength(bytes),
        Buffer.byteLength(current.body),
        'Keep exact inventory unchanged to exercise the byte comparison',
      );
      current.body = bytes;
      expected = /Latest empty state changed since backup/;
    } else if (change === 'backup-bytes') {
      await writeFile(
        path.join(fixture.root, row.file),
        JSON.stringify(pulledCleanupState),
      );
      expected = /Offline backup changed/;
    } else if (change === 'backup-version-metadata') {
      row.etag = 'unreviewed-etag';
      await writeFile(manifest, JSON.stringify(backup));
      expected = /State backup inventory differs/;
    } else if (change === 'missing-current-backup') {
      backup.files = backup.files.filter((r) => r !== row);
      backup.files.push({ ...backup.files[0] });
      await writeFile(manifest, JSON.stringify(backup));
      expected = /Exact reviewed state backup required/;
    } else {
      const originalAws = fixture.io.aws;
      fixture.io.aws = async (args, options) => {
        const result = await originalAws(args, options);
        return args[1] === 'head-object' &&
          args[args.indexOf('--key') + 1] === stateKey
          ? { ...result, VersionId: 'unreviewed-new-version' }
          : result;
      };
      expected = /Latest state version changed since backup/;
    }
    let plans = 0;
    const originalTerraform = fixture.io.terraform;
    fixture.io.terraform = async (...args) => {
      plans++;
      return originalTerraform(...args);
    };
    await assert.rejects(fixture.prepare('rejected-state-plan'), expected);
    assert.equal(plans, 0);
    assert.equal(fixture.deletions.length, 0);
    assert.equal(fixture.bootstrapApplies, 0);
    assert.equal(
      fixture.current('sessions/operation-lock.json').version,
      'a-current-maintenance-lease',
    );
  });
}

for (const [description, key] of [
  ['native-lock delete marker', stateLockKey],
  ['latest empty application state', stateKey],
]) {
  test(`actual support cleanup interrupts and resumes without exposing history behind the ${description}`, async (t) => {
    for (const fault of ['before-next', 'after-delete'])
      await t.test(fault, async (child) => {
        const fixture = await supportCleanupFixture(child, key, fault);
        const first = await fixture.prepare('cleanup-first');
        await fixture.request(first);
        await assert.rejects(
          operatorCommand(
            'bootstrap-destroy',
            fixture.root,
            target,
            settings,
            fixture.io,
          ),
          /Injected/,
        );
        assert.equal(fixture.bootstrapApplies, 0);
        assert(
          fixture.current('sessions/operation-lock.json')?.version ===
            'a-current-maintenance-lease',
        );
        assert(
          fixture.observations.every(
            (row) => !row.liveLock && !row.nonemptyState,
          ),
          'Old lock/state must never become current',
        );
        const journal = JSON.parse(
          await readFile(
            path.join(
              fixture.root,
              '.local/aws/bootstrap/reviews/cleanup-first/support-cleanup.journal.json',
            ),
            'utf8',
          ),
        );
        assert(journal.pending);
        if (fault === 'after-delete')
          assert(
            journal.pending.latest === false &&
              !fixture.objects.has(
                journal.pending.key + '\0' + journal.pending.version,
              ),
          );
        else
          assert(
            fixture.objects.has(
              journal.pending.key + '\0' + journal.pending.version,
            ),
          );
        const resumed = await fixture.prepare(
          'cleanup-resume',
          'cleanup-first',
        );
        assert.notEqual(
          resumed.planSha256,
          first.planSha256,
          'Resume needs a fresh saved plan and exact approval',
        );
        await fixture.request({ ...resumed, cleanupSha256: 'unreviewed' });
        const deletedBefore = fixture.deletions.length;
        await assert.rejects(
          operatorCommand(
            'bootstrap-destroy',
            fixture.root,
            target,
            settings,
            fixture.io,
          ),
          /Exact reviewed versions/,
        );
        assert.equal(fixture.deletions.length, deletedBefore);
        // An invalid approval consumes that plan; prepare another exact review before proceeding.
        const final = await fixture.prepare('cleanup-final', 'cleanup-first');
        await fixture.request(final);
        await operatorCommand(
          'bootstrap-destroy',
          fixture.root,
          target,
          settings,
          fixture.io,
        );
        assert.equal(fixture.bootstrapApplies, 1);
        assert.equal(fixture.objects.size, 0);
        assert.deepEqual(fixture.deletions.at(-1), {
          key: 'sessions/operation-lock.json',
          version: 'a-current-maintenance-lease',
        });
        assert(
          fixture.observations.every(
            (row) => !row.liveLock && !row.nonemptyState,
          ),
        );
        assert(
          fixture.observations
            .filter((row) => row.otherObjects > 0)
            .every((row) => row.leaseVersion === 'a-current-maintenance-lease'),
        );
        for (const current of fixture.originalInventory.filter(
          (row) => row.latest,
        )) {
          const currentPosition = fixture.deletions.findIndex(
            (row) => row.key === current.key && row.version === current.version,
          );
          for (const historical of fixture.originalInventory.filter(
            (row) => row.key === current.key && !row.latest,
          ))
            assert(
              fixture.deletions.findIndex(
                (row) =>
                  row.key === historical.key &&
                  row.version === historical.version,
              ) < currentPosition,
            );
        }
        const receipt = JSON.parse(
          await readFile(
            path.join(
              fixture.root,
              '.local/aws/bootstrap/reviews/cleanup-final/removal.json',
            ),
            'utf8',
          ),
        );
        assert(receipt.verified);
        const resumedJournal = JSON.parse(
          await readFile(
            path.join(
              fixture.root,
              '.local/aws/bootstrap/reviews/cleanup-final/support-cleanup.journal.json',
            ),
            'utf8',
          ),
        );
        assert.equal(resumedJournal.pending, null);
        assert.equal(
          resumedJournal.removed.length,
          fixture.originalInventory.length,
        );
      });
  });
}

for (const scenario of [
  'success',
  'init-fails',
  'existing',
  'raced-put',
  'wrong-source-lineage',
  'wrong-remote-identity',
  'active-lease',
  'active-native-lock',
  'state-history',
]) {
  test(`actual empty-state migration controller: ${scenario}`, async (t) => {
    const root = await scratch(t);
    const source = Buffer.from(
      JSON.stringify(
        {
          ...emptyState,
          ...(scenario === 'wrong-source-lineage'
            ? { lineage: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }
            : {}),
        },
        null,
        2,
      ) + '\n',
    );
    const originalBackup = Buffer.from('historical backup remains untouched');
    await writeInside(root, 'infra/aws/terraform.tfstate', source);
    await writeInside(
      root,
      'infra/aws/terraform.tfstate.backup',
      originalBackup,
    );
    await writeInside(
      root,
      'infra/aws/versions.tf',
      'terraform { backend "s3" {} }',
    );
    await writeInside(
      root,
      '.local/aws/session-request.json',
      JSON.stringify({
        reviewId: 'empty-transfer',
        stateFile: 'infra/aws/terraform.tfstate',
        stateSha256: sha256(source),
      }),
    );
    let remote = scenario === 'existing' ? source : undefined;
    let initSucceeded = false,
      connections = 0,
      stateWrites = 0;
    const locks = new Map(),
      calls = [];
    const io = {
      env: {
        AWS_SHARED_CREDENTIALS_FILE: 'fixture',
        AWS_CONFIG_FILE: 'fixture',
      },
      aws: async (args) => {
        calls.push(args);
        assert.equal(
          args[args.indexOf('--bucket') + 1],
          settings.supportBucket,
        );
        assert.equal(
          args[args.indexOf('--expected-bucket-owner') + 1],
          target.accountId,
        );
        const action = args[1],
          key = args[args.indexOf('--key') + 1];
        if (action === 'head-bucket') return {};
        if (action === 'get-bucket-versioning') return { Status: 'Enabled' };
        if (action === 'get-bucket-encryption')
          return {
            ServerSideEncryptionConfiguration: {
              Rules: [
                {
                  ApplyServerSideEncryptionByDefault: {
                    SSEAlgorithm: 'AES256',
                  },
                },
              ],
            },
          };
        if (action === 'get-public-access-block')
          return {
            PublicAccessBlockConfiguration: {
              a: true,
              b: true,
              c: true,
              d: true,
            },
          };
        if (action === 'get-bucket-policy')
          return {
            Policy: JSON.stringify({
              Statement: [
                {
                  Effect: 'Deny',
                  Condition: { Bool: { 'aws:SecureTransport': 'false' } },
                },
              ],
            }),
          };
        if (action === 'head-object')
          return key === stateKey
            ? remote
              ? {}
              : undefined
            : scenario === 'active-native-lock'
              ? {}
              : undefined;
        if (action === 'list-object-versions')
          return {
            IsTruncated: false,
            Versions:
              scenario === 'state-history'
                ? [{ Key: stateKey, VersionId: 'old' }]
                : [],
          };
        if (action === 'put-object') {
          assert(
            args.includes('--if-none-match') &&
              args[args.indexOf('--if-none-match') + 1] === '*',
          );
          assert.equal(
            args[args.indexOf('--server-side-encryption') + 1],
            'AES256',
          );
          const bytes = await readFile(args[args.indexOf('--body') + 1]);
          assert.equal(
            args[args.indexOf('--checksum-sha256') + 1],
            Buffer.from(sha256(bytes), 'hex').toString('base64'),
          );
          if (key === stateKey) {
            assert(
              initSucceeded &&
                locks.has(stateLockKey) &&
                locks.has('sessions/operation-lock.json'),
            );
            if (scenario === 'raced-put') {
              remote = Buffer.from('concurrent state');
              throw new Error('PreconditionFailed');
            }
            assert(!remote);
            remote = bytes;
            stateWrites++;
            return { ETag: 'state' };
          }
          if (
            scenario === 'active-lease' &&
            key === 'sessions/operation-lock.json'
          )
            throw new Error('PreconditionFailed');
          assert(!locks.has(key));
          locks.set(key, 'etag-' + key);
          return { ETag: locks.get(key) };
        }
        if (action === 'delete-object') {
          assert.notEqual(key, stateKey, 'State must never be deleted');
          assert.equal(args[args.indexOf('--if-match') + 1], locks.get(key));
          locks.delete(key);
          return {};
        }
        assert.equal(action, 'get-object');
        assert.equal(key, stateKey);
        const data =
          scenario === 'wrong-remote-identity'
            ? Buffer.from(
                JSON.stringify({
                  ...emptyState,
                  serial: 0,
                  lineage: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
                }),
              )
            : remote;
        await writeFile(args.at(-1), data);
        return {
          ServerSideEncryption: 'AES256',
          ChecksumSHA256: Buffer.from(sha256(data), 'hex').toString('base64'),
        };
      },
      run: async (program, args, options) => {
        assert.equal(program, 'terraform');
        assert(args.includes('-reconfigure'));
        assert(!args.includes('-migrate-state'));
        if (scenario === 'init-fails') throw new Error('init failed');
        // Real Terraform can report successful init without copying an empty state.
        assert.equal(remote, undefined);
        await writeInside(
          root,
          '.local/aws-session/migrations/empty-transfer/.terraform/terraform.tfstate',
          JSON.stringify({
            backend: { type: 's3', config: backendConfig(target, settings) },
          }),
        );
        assert(options.env.TF_DATA_DIR.includes('empty-transfer'));
        initSucceeded = true;
        return '';
      },
      terraform: async (args) => {
        if (args[0] === 'init') {
          connections++;
          assert(locks.has('sessions/operation-lock.json'));
          assert(!locks.has(stateLockKey));
          assert(remote.equals(source));
          await writeInside(
            root,
            'infra/aws/.terraform/terraform.tfstate',
            JSON.stringify({
              backend: { type: 's3', config: backendConfig(target, settings) },
            }),
          );
          return '';
        }
        assert.equal(args.join(' '), 'state pull');
        return remote.toString();
      },
    };
    const invoke = () =>
      operatorCommand('state-migrate', root, target, settings, io);
    if (scenario === 'success') {
      await invoke();
      assert(remote.equals(source));
      assert.equal(stateWrites, 1);
      assert.equal(connections, 1);
      const receipt = JSON.parse(
        await readFile(
          path.join(
            root,
            '.local/aws-session/backups/empty-transfer/migration-receipt.json',
          ),
        ),
      );
      assert.equal(receipt.before.serial, 1103);
      assert.deepEqual(receipt.before, receipt.after);
      assert.equal(receipt.originalBytesSha256, sha256(source));
    } else {
      await assert.rejects(invoke());
      assert.equal(connections, 0);
      if (scenario !== 'wrong-remote-identity') assert.equal(stateWrites, 0);
      if (scenario === 'raced-put')
        assert.equal(remote.toString(), 'concurrent state');
    }
    assert(
      (await readFile(path.join(root, 'infra/aws/terraform.tfstate'))).equals(
        source,
      ),
    );
    assert(
      (
        await readFile(path.join(root, 'infra/aws/terraform.tfstate.backup'))
      ).equals(originalBackup),
    );
    assert.equal(locks.size, 0);
    assert(
      !calls.some(
        (args) =>
          args.includes('force-unlock') || args.includes('delete-objects'),
      ),
    );
  });
}

test('early actual delivery failure retains safe CI phase before any checkpoint', async (t) => {
  const root = await scratch(t),
    secret = 'PRIVATE_SENTINEL_credential_state_token';
  const messages = [];
  t.mock.method(console, 'log', (...args) => messages.push(args.join(' ')));
  t.mock.method(console, 'error', (...args) => messages.push(args.join(' ')));
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error(secret);
  });
  let failure;
  try {
    await deliver(
      {
        root,
        target,
        settings,
        mode: 'github',
        request: { operation: 'plan', reference: '101:1' },
        operationId: 'run-401-1',
        parent: { GH_TOKEN: secret },
      },
      {},
    );
  } catch (error) {
    failure = error;
  }
  assert(failure);
  assert.equal(failure.message, secret);
  assert(
    safeSessionFailure(failure).includes(
      'phase=ci-metadata-read; reason=operation-failed',
    ),
  );
  assert(messages.some((m) => m.includes('ci-metadata-read')));
  assert(!messages.join('\n').includes(secret));
  await assert.rejects(
    access(path.join(root, '.local/aws-session/active.json')),
  );
});

test('allowlisted phases reject raw messages, spoofed codes and nested diagnostic substitution', async (t) => {
  const messages = [];
  t.mock.method(console, 'log', (m) => messages.push(m));
  t.mock.method(console, 'error', (m) => messages.push(m));
  const secret = 'Guarded PRIVATE_SENTINEL_password_plan';
  const error = Object.assign(new Error(secret), {
    awsCode: secret,
    phase: secret,
    reason: secret,
  });
  assert(!safeSessionFailure(error).includes(secret));
  await assert.rejects(
    sessionPhase('ci-selection', () =>
      sessionPhase('ci-source-read', async () => {
        throw error;
      }),
    ),
  );
  assert(
    safeSessionFailure(error).includes(
      'phase=ci-source-read; reason=operation-failed',
    ),
  );
  assert(!messages.join('\n').includes(secret));
  await assert.rejects(sessionPhase(secret, async () => {}));
  assert(!messages.join('\n').includes(secret));
});

test('actual CI read denial is identified as GitHub access, never guessed AWS IAM denial', async (t) => {
  const root = await scratch(t);
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('PRIVATE_SENTINEL_response', { status: 403 }),
  );
  let failure;
  try {
    await deliver(
      {
        root,
        target,
        settings,
        mode: 'github',
        request: { operation: 'plan', reference: '101:1' },
        operationId: 'run-402-1',
        parent: { GH_TOKEN: 'synthetic' },
      },
      {},
    );
  } catch (e) {
    failure = e;
  }
  assert(
    safeSessionFailure(failure).includes(
      'phase=ci-metadata-read; reason=github-access-denied',
    ),
  );
  assert(!safeSessionFailure(failure).includes('PRIVATE_SENTINEL'));
});

for (const storageFails of [false, true]) {
  test(`Terraform failure before checkpoint retains redacted private evidence; storage failure=${storageFails}`, async (t) => {
    const root = await scratch(t),
      messages = [];
    t.mock.method(console, 'error', (value) => messages.push(value));
    t.mock.method(console, 'log', (value) => messages.push(value));
    const parent = {
      ...runner,
      GITHUB_RUN_ID: '501',
      GITHUB_RUN_ATTEMPT: '1',
      GH_TOKEN: 'private-gh-token-value',
      CUSTOM_PASSWORD: 'private password with spaces',
    };
    let uploads = 0,
      payload,
      key;
    const execute = async (program, args) => {
      if (program === 'terraform')
        throw Object.assign(new Error('RAW_PRIVATE_EXCEPTION'), {
          code: 17,
          stderr: `Error loading state: backend transport failed\n${parent.AWS_SECRET_ACCESS_KEY}\n${parent.GH_TOKEN}\n${parent.CUSTOM_PASSWORD}\n${encodeURIComponent(parent.CUSTOM_PASSWORD)}\nAuthorization: Bearer unseen-secret\nhttps://example.test/?token=hidden\n${target.accountId}\n${settings.lineage}`,
          stdout: 'RAW_STATE_STDOUT_MUST_NEVER_BE_RETAINED',
        });
      assert.equal(program, 'aws');
      if (args.includes('get-caller-identity'))
        return {
          stdout: JSON.stringify({
            Account: target.accountId,
            Arn: `arn:aws:sts::${target.accountId}:assumed-role/${target.prefix}-github-delivery/fixture-501-1`,
          }),
        };
      uploads++;
      assert(args.includes('--expected-bucket-owner'));
      assert.equal(
        args[args.indexOf('--expected-bucket-owner') + 1],
        target.accountId,
      );
      assert.equal(
        args[args.indexOf('--server-side-encryption') + 1],
        'AES256',
      );
      key = args[args.indexOf('--key') + 1];
      payload = await readFile(args[args.indexOf('--body') + 1], 'utf8');
      if (storageFails)
        throw Object.assign(new Error('STORAGE_ERROR_PRIVATE'), {
          stderr: 'An error occurred (AccessDenied)',
        });
      return { stdout: '{"ETag":"fixture"}' };
    };
    const io = operations(root, target, settings, 'github', parent, execute);
    await io.aws(['sts', 'get-caller-identity']);
    let failure;
    try {
      await sessionPhase('state-pull', () => io.terraform(['state', 'pull']));
    } catch (error) {
      failure = error;
    }
    assert(failure);
    assert(
      safeSessionFailure(failure).includes(
        'phase=state-pull; reason=terraform-command-failed',
      ),
    );
    assert.equal(uploads, 1);
    assert.match(key, /^sessions\/run-501-1\/diagnostics\/[a-f0-9]{64}\.json$/);
    const record = JSON.parse(payload);
    assert.equal(record.exitStatus, 17);
    assert.equal(record.command, 'state-pull');
    assert(
      record.stderr.includes('Error loading state: backend transport failed'),
    );
    for (const secret of [
      parent.AWS_SECRET_ACCESS_KEY,
      parent.GH_TOKEN,
      parent.CUSTOM_PASSWORD,
      encodeURIComponent(parent.CUSTOM_PASSWORD),
      target.accountId,
      settings.lineage,
      'unseen-secret',
      'hidden',
      'RAW_STATE_STDOUT',
      'RAW_PRIVATE_EXCEPTION',
      'STORAGE_ERROR_PRIVATE',
    ]) {
      assert(!payload.includes(secret), secret);
      assert(!messages.join('\n').includes(secret), secret);
    }
    assert(!messages.join('\n').includes('Error loading state'));
    const hash = key.split('/').at(-1);
    assert.equal(sha256(Buffer.from(payload)), hash.slice(0, -5));
    assert.equal(
      await readFile(
        path.join(root, '.local/aws-session/diagnostics', hash),
        'utf8',
      ),
      payload,
    );
    assert(
      messages.some((m) =>
        m.includes(
          storageFails
            ? 'diagnostic storage failed'
            : 'sessions/run-501-1/diagnostics/',
        ),
      ),
    );
    reviewedVersions({
      Versions: [
        {
          Key: key,
          VersionId: 'v1',
          IsLatest: true,
          Size: payload.length,
          ETag: 'fixture',
        },
      ],
    });
    await assert.rejects(
      access(path.join(root, '.local/aws-session/active.json')),
    );
  });
}

test('Terraform diagnostic stderr bounds, structured state and generic secret formats fail closed', () => {
  assert.equal(
    redactTerraformStderr(
      '{"lineage":"private","serial":1103}',
      {},
      target,
      settings,
    ),
    '[REDACTED_STRUCTURED_CONTENT]',
  );
  const value = redactTerraformStderr(
    'Error\n' +
      'message '.repeat(10000) +
      '\nghp_unseenToken\neyJabcdef.xyz.def\n-----BEGIN PRIVATE KEY-----\nprivate-key\n-----END PRIVATE KEY-----',
    {},
    target,
    settings,
  );
  assert(Buffer.byteLength(value) <= 16386);
  assert(!value.includes('unseenToken'));
  assert(!value.includes('private-key'));
  assert(
    !redactTerraformStderr(
      'ghp_unseenToken eyJabc.def.ghi',
      {},
      target,
      settings,
    ).includes('unseenToken'),
  );
});

test('Terraform private diagnostics never upload before exact STS identity verification', async (t) => {
  const root = await scratch(t),
    messages = [];
  t.mock.method(console, 'error', (m) => messages.push(m));
  const parent = { ...runner, GITHUB_RUN_ID: '502', GITHUB_RUN_ATTEMPT: '1' };
  let awsCalls = 0;
  const io = operations(
    root,
    target,
    settings,
    'github',
    parent,
    async (program) => {
      if (program === 'aws') {
        awsCalls++;
        throw new Error('must not call AWS');
      }
      throw Object.assign(new Error('PRIVATE'), {
        code: 3,
        stderr: 'Error: fixture failure',
      });
    },
  );
  await assert.rejects(
    sessionPhase('terraform-version', () =>
      io.run('terraform', ['version', '-json']),
    ),
  );
  assert.equal(awsCalls, 0);
  assert(messages.some((m) => m.includes('storage failed')));
  assert(
    !redactTerraformStderr(
      '-----BEGIN PRIVATE KEY-----\nsecret-key-value\n-----END PRIVATE KEY-----',
      {},
      target,
      settings,
    ).includes('secret-key-value'),
  );
  assert(
    Buffer.byteLength(
      redactTerraformStderr('€'.repeat(20000), {}, target, settings),
    ) <= 16384,
  );
});

test('readonly application provider installation includes verified Linux and Windows package hashes', async () => {
  const lock = await readFile('infra/aws/.terraform.lock.hcl', 'utf8');
  assert(lock.includes('version     = "6.74.0"'));
  // Package identities independently obtained from signed upstream provider releases.
  for (const hash of [
    'h1:GX7SKlV247NJ8PMuI3qvO//dcXb6UZYTXxJhLB4Yx/g=',
    'h1:BT+sqgXa/XnH4zgVgG2ZEda3WVr6wSJyJbcv64hBTtg=',
  ])
    assert(
      lock.includes('"' + hash + '"'),
      'Missing verified runtime-platform provider checksum',
    );
});

async function postPlanFixture(t, fault, storageFails = false) {
  const root = await scratch(t);
  await copyReviewedSource(root);
  for (const member of lambdaPaths)
    await writeInside(root, member, Buffer.from('offline-exclusive-package'));
  for (const [name, value] of Object.entries({
    '.local/aws/target.json': target,
    '.local/aws/session.json': settings,
    'infra/aws/.terraform/terraform.tfstate': {
      backend: { type: 's3', config: backendConfig(target, settings) },
    },
    '.local/aws/backend-connection.json': { lineage: settings.lineage },
  }))
    await writeInside(root, name, JSON.stringify(value));
  const parent = {
    ...runner,
    EVENTSPHERE_AUTH_MODE: 'github',
    GITHUB_RUN_ID: '601',
    GITHUB_RUN_ATTEMPT: '1',
    CUSTOM_PASSWORD: 'private fixture password with spaces',
  };
  const plan = firstApplyPlan(),
    uploads = [],
    calls = [];
  let pulls = 0;
  const execute = async (program, args) => {
    if (program === 'terraform') {
      const command = args[1];
      calls.push('terraform ' + command);
      if (command === 'state') {
        pulls++;
        if (pulls === 3 && fault === 'plan-metadata')
          await mkdir(path.join(root, workPath, 'apply.tfplan.json'));
        return {
          stdout: JSON.stringify(
            pulls === 3 && fault === 'plan-state-check'
              ? { ...emptyState, serial: 1104 }
              : emptyState,
          ),
        };
      }
      if (command === 'plan') {
        await writeFile(args[args.indexOf('-out') + 1], 'offline-binary-plan');
        return { stdout: 'PRIVATE_PLAN_STDOUT_MUST_NOT_BE_DIAGNOSTIC' };
      }
      assert.equal(command, 'show');
      if (!args[3])
        return { stdout: '{"values":{"root_module":{"resources":[]}}}' };
      if (fault === 'terraform-show')
        throw Object.assign(new Error('RAW_EXEC_EXCEPTION'), {
          code: 23,
          signal: 'SIGTERM',
          stderr: `Error: provider schema unavailable\n${parent.CUSTOM_PASSWORD}\n${parent.AWS_SECRET_ACCESS_KEY}\n${target.accountId}\n${settings.lineage}`,
          stdout: 'PRIVATE_PLAN_STDOUT_MUST_NOT_BE_DIAGNOSTIC',
        });
      if (fault === 'plan-json')
        return {
          stdout: '{"resources": "PRIVATE_PLAN_STDOUT_MUST_NOT_BE_DIAGNOSTIC"',
        };
      if (fault === 'plan-review')
        plan.variables.account_id.value = 'wrong-owner';
      if (fault === 'plan-fingerprint') await unlink(path.join(root, '.nvmrc'));
      return { stdout: JSON.stringify(plan) };
    }
    assert.equal(program, 'aws');
    if (args.includes('get-caller-identity'))
      return {
        stdout: JSON.stringify({
          Account: target.accountId,
          Arn: `arn:aws:sts::${target.accountId}:assumed-role/${target.prefix}-github-delivery/offline-601`,
        }),
      };
    if (args.includes('head-bucket'))
      throw Object.assign(new Error('absent'), {
        stderr: 'An error occurred (404)',
      });
    assert(
      args.includes('put-object'),
      'Only injected private diagnostic writes are permitted',
    );
    assert.equal(
      args[args.indexOf('--expected-bucket-owner') + 1],
      target.accountId,
    );
    assert.equal(args[args.indexOf('--server-side-encryption') + 1], 'AES256');
    const bytes = await readFile(args[args.indexOf('--body') + 1]);
    const key = args[args.indexOf('--key') + 1];
    assert.equal(key, `sessions/run-601-1/diagnostics/${sha256(bytes)}.json`);
    assert.equal(
      args[args.indexOf('--checksum-sha256') + 1],
      Buffer.from(sha256(bytes), 'hex').toString('base64'),
    );
    uploads.push(JSON.parse(bytes));
    if (storageFails) throw new Error('PRIVATE_STORAGE_FAILURE');
    return { stdout: '{}' };
  };
  return {
    root,
    parent,
    uploads,
    calls,
    invoke: () =>
      runAwsInfra({
        root,
        args: ['plan', '--output-dir', workPath],
        parent,
        execute,
      }),
  };
}

test('actual runAwsInfra completes the offline 91-create post-plan review with diagnostic source fingerprinted', async (t) => {
  t.mock.method(console, 'log', () => {});
  const fixture = await postPlanFixture(t);
  await fixture.invoke();
  const review = JSON.parse(
    await readFile(path.join(fixture.root, workPath, 'apply.tfplan.json')),
  );
  assert.equal(review.summary.length, 91);
  assert(review.summary.every((r) => r.actions.join(',') === 'create'));
  assert.equal(review.fingerprint, digest(review.inputs));
  assert(
    review.inputs.frontend.files.some(
      (f) => f.path === 'scripts/session-diagnostics.mjs',
    ),
  );
  assert.equal(fixture.uploads.length, 0);
});

for (const fault of [
  'terraform-show',
  'plan-json',
  'plan-review',
  'plan-fingerprint',
  'plan-state-check',
  'plan-metadata',
]) {
  for (const storageFails of [false, true]) {
    test(`actual runAwsInfra privately captures ${fault}; diagnostic storage fails=${storageFails}`, async (t) => {
      const messages = [];
      // Child stdout is captured by appCommand, never a diagnostic/public log.
      t.mock.method(console, 'log', () => {});
      t.mock.method(console, 'error', (m) => messages.push(m));
      const fixture = await postPlanFixture(t, fault, storageFails);
      let failure;
      try {
        await fixture.invoke();
      } catch (error) {
        failure = error;
      }
      assert(failure);
      assert.equal(fixture.uploads.length, 1, 'No recursive diagnostic upload');
      const record = fixture.uploads[0];
      assert.equal(
        record.phase,
        fault === 'terraform-show' ? 'plan-json' : fault,
      );
      if (fault === 'terraform-show') {
        assert.equal(record.exitStatus, 23);
        assert.equal(record.signal, 'SIGTERM');
        assert.equal(record.command, 'terraform');
        assert(record.stderr.includes('provider schema unavailable'));
        assert(safeInfraFailure(failure).includes('terraform-command-failed'));
      } else {
        assert.equal(record.command, 'controller');
        assert(
          record.location === null ||
            /[a-z-]+\.mjs:\d+:\d+/.test(record.location),
        );
        if (fault === 'plan-json')
          assert.equal(
            record.message,
            'Invalid JSON during controller processing',
          );
        if (fault === 'plan-fingerprint') assert.equal(failure.code, 'ENOENT');
        if (fault === 'plan-review' || fault === 'plan-state-check')
          assert.equal(failure.code, 'ERR_ASSERTION');
      }
      assert(safeInfraFailure(failure).includes(`phase=${record.phase}`));
      const payload = JSON.stringify(record);
      for (const secret of [
        fixture.parent.CUSTOM_PASSWORD,
        fixture.parent.AWS_SECRET_ACCESS_KEY,
        target.accountId,
        settings.lineage,
        'PRIVATE_PLAN_STDOUT',
        'RAW_EXEC_EXCEPTION',
        'PRIVATE_STORAGE_FAILURE',
      ]) {
        assert(!payload.includes(secret));
        assert(!messages.join('\n').includes(secret));
      }
      assert(!messages.join('\n').includes('provider schema unavailable'));
      assert(
        messages.some((m) =>
          m.includes(
            storageFails
              ? 'diagnostic storage failed'
              : 'Session diagnostic: sessions/run-601-1/diagnostics/',
          ),
        ),
      );
      assert(!fixture.calls.includes('terraform apply'));
      assert.equal(
        await readFile(
          path.join(fixture.root, workPath, 'apply.tfplan'),
          'utf8',
        ),
        'offline-binary-plan',
      );
    });
  }
}

for (const storageFails of [false, true]) {
  test(`actual child command boundary retains status and exact references; storage fails=${storageFails}`, async (t) => {
    const root = await scratch(t),
      messages = [];
    t.mock.method(console, 'error', (m) => messages.push(m));
    const parent = {
      ...runner,
      GITHUB_RUN_ID: '602',
      GITHUB_RUN_ATTEMPT: '1',
      CUSTOM_PASSWORD: 'private boundary password',
    };
    const reference = `sessions/run-602-1/diagnostics/${'a'.repeat(64)}.json`;
    const foreign = `sessions/run-999-1/diagnostics/${'b'.repeat(64)}.json`;
    const error = Object.assign(new Error('RAW_EXCEPTION_PRIVATE'), {
      code: 19,
      signal: 'SIGTERM',
      stdout: 'PRIVATE_STATE_STDOUT',
      stderr: `Session diagnostic: ${reference}\nSession diagnostic: ${foreign}\nchild failure ${parent.CUSTOM_PASSWORD}\n${parent.AWS_SECRET_ACCESS_KEY}`,
    });
    let payload;
    const io = operations(
      root,
      target,
      settings,
      'github',
      parent,
      async (program, args) => {
        assert.equal(program, 'aws');
        if (args.includes('get-caller-identity'))
          return {
            stdout: JSON.stringify({
              Account: target.accountId,
              Arn: `arn:aws:sts::${target.accountId}:assumed-role/${target.prefix}-github-delivery/offline-602`,
            }),
          };
        assert(args.includes('put-object'));
        payload = JSON.parse(await readFile(args[args.indexOf('--body') + 1]));
        if (storageFails) throw new Error('PRIVATE_STORAGE_FAILURE');
        return { stdout: '{}' };
      },
    );
    await io.aws(['sts', 'get-caller-identity']);
    await assert.rejects(
      appCommand(root, 'plan', 'github', parent, io, async () => {
        throw error;
      }),
      (e) => e === error,
    );
    assert.equal(payload.command, 'aws-deploy');
    assert.equal(payload.phase, 'child-command');
    assert.equal(payload.exitStatus, 19);
    assert.equal(payload.signal, 'SIGTERM');
    assert(messages.some((m) => m === `Session diagnostic: ${reference}`));
    assert(!messages.join('\n').includes(foreign));
    assert(safeSessionFailure(error).includes('application-command-failed'));
    for (const secret of [
      'PRIVATE_STATE_STDOUT',
      'RAW_EXCEPTION_PRIVATE',
      parent.CUSTOM_PASSWORD,
      parent.AWS_SECRET_ACCESS_KEY,
    ]) {
      assert(!JSON.stringify(payload).includes(secret));
      assert(!messages.join('\n').includes(secret));
    }
  });
}

test('processing diagnostics omit structured parse/validation values and use bounded allowlisted details', () => {
  const syntax = new SyntaxError(
    'bad plan {"resource_changes":"PRIVATE_PLAN"}',
  );
  assert(
    !JSON.stringify(
      processingDiagnostic(syntax, 'plan-json', {}, target, settings),
    ).includes('PRIVATE_PLAN'),
  );
  const assertion = Object.assign(
    new Error('Guard rejected\n{"outputs":"PRIVATE_STATE"}'),
    { code: 'ERR_ASSERTION' },
  );
  const record = processingDiagnostic(
    assertion,
    'plan-review',
    {},
    target,
    settings,
  );
  assert.equal(record.message, 'Guard rejected');
  assert.equal(record.errorCode, 'ERR_ASSERTION');
  assert(!JSON.stringify(record).includes('PRIVATE_STATE'));
});

test('inner controller cannot upload diagnostics before exact runner identity verification', async (t) => {
  const fixture = await postPlanFixture(t, 'plan-review');
  const messages = [],
    calls = [];
  t.mock.method(console, 'error', (m) => messages.push(m));
  await assert.rejects(
    runAwsInfra({
      root: fixture.root,
      args: ['plan', '--output-dir', workPath],
      parent: fixture.parent,
      execute: async (program, args) => {
        calls.push([program, args]);
        assert.equal(program, 'aws');
        assert(args.includes('get-caller-identity'));
        return {
          stdout: JSON.stringify({
            Account: target.accountId,
            Arn: `arn:aws:sts::${target.accountId}:assumed-role/foreign-role/not-ours`,
          }),
        };
      },
    }),
    /Wrong assumed deployment role/,
  );
  assert.equal(calls.length, 1);
  assert(messages.some((m) => m.includes('diagnostic storage failed')));
  assert(!messages.join('\n').includes(target.accountId));
});

test('child diagnostic writer failure preserves the original exception even if it throws directly', async (t) => {
  const root = await scratch(t),
    error = Object.assign(new Error('private child error'), { code: 7 });
  t.mock.method(console, 'error', () => {});
  await assert.rejects(
    appCommand(
      root,
      'plan',
      'local',
      {},
      {
        diagnose: async () => {
          throw new Error('storage unavailable');
        },
      },
      async () => {
        throw error;
      },
    ),
    (e) => e === error,
  );
});
