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
} from '../../scripts/aws-session.mjs';
import { runAwsInfra } from '../../scripts/aws-deploy.mjs';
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
        Size: 4,
        ETag: 'etag',
      },
    ],
    DeleteMarkers: [
      { Key: 'sessions/operation-lock.json', VersionId: 'marker1' },
    ],
  });
  const backup = {
    verified: true,
    inventorySha256: digest(rows),
    stateSha256: digest(emptyState),
    bootstrapStateSha256: 'a'.repeat(64),
    files: [{ file: 'fixture' }],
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
    { key: 'application/terraform.tfstate', version: 'one' },
    { key: 'sessions/operation-lock.json', version: 'two' },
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
    ],
    DeleteMarkers: [
      { Key: stateLockKey, VersionId: 'unlock-marker-1', IsLatest: true },
    ],
  };
  const rows = reviewedVersions(listing);
  assert.equal(rows.length, 3);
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
