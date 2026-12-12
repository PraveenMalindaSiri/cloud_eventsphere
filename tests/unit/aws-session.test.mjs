import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { zipSync } from 'fflate';
import {
  targetConfig,
  awsEnvironment,
  providerAuthentication,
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
} from '../../scripts/session-safety.mjs';
import {
  bundleSession,
  inspectBundle,
  restoreBundle,
  bundleMemberAllowed,
  writeInside,
  checkpointSession,
} from '../../scripts/session-store.mjs';
import { selectedSource, boundedChecks } from '../../scripts/aws-session.mjs';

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
