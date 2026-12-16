import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { sha256, digest } from './frontend-safety.mjs';

export const lambdaPaths = [
  'services/catalogue/dist/lambda/function.zip',
  'services/reservation/dist/lambda/function.zip',
  'services/reservation/dist/publisher/function.zip',
  'services/ticketing/dist/lambda/function.zip',
  'support/attendee-registration/dist/lambda/function.zip',
];
export const workPath = '.local/aws-session/work';
export const stateKey = 'application/terraform.tfstate';
export const stateLockKey = stateKey + '.tflock';
export const sessionId = (value) => {
  assert(/^run-[1-9]\d{0,19}-[1-9]\d{0,3}$/.test(value), 'Invalid session ID');
  return value;
};
export function sessionSettings(value, target) {
  assert.deepEqual(
    Object.keys(value).sort(),
    [
      'deploymentRoleArn',
      'existingOidcProviderArn',
      'lineage',
      'oidcSubject',
      'ownerId',
      'repository',
      'repositoryId',
      'subjectFormat',
      'subjectVerified',
      'supportBucket',
    ].sort(),
    'Unexpected or missing session setup fields',
  );
  assert(
    /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value.repository),
    'Invalid repository',
  );
  for (const key of ['ownerId', 'repositoryId'])
    assert(/^[1-9]\d{0,19}$/.test(value[key]), 'Verified GitHub IDs required');
  assert.equal(
    value.subjectVerified,
    true,
    'Verify actual repository OIDC format first',
  );
  const [owner, repo] = value.repository.split('/');
  assert(
    ['immutable', 'legacy'].includes(value.subjectFormat),
    'Choose verified OIDC format',
  );
  const subject =
    value.subjectFormat === 'immutable'
      ? `repo:${owner}@${value.ownerId}/${repo}@${value.repositoryId}:ref:refs/heads/main`
      : `repo:${value.repository}:ref:refs/heads/main`;
  assert(
    value.oidcSubject === subject,
    'OIDC subject must identify this repository/main exactly',
  );
  const bucket = `${target.prefix}-${target.accountId}-${target.region}-session`;
  assert(
    bucket.length <= 63 && value.supportBucket === bucket,
    'Wrong support bucket',
  );
  assert(
    value.deploymentRoleArn ===
      `arn:aws:iam::${target.accountId}:role/${target.prefix}-github-delivery`,
    'Wrong dedicated deployment role',
  );
  assert(
    value.existingOidcProviderArn === null ||
      value.existingOidcProviderArn ===
        `arn:aws:iam::${target.accountId}:oidc-provider/token.actions.githubusercontent.com`,
    'Wrong shared provider ARN',
  );
  assert(
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value.lineage),
    'Preserved state lineage required',
  );
  return { ...value };
}
export function runnerCredentials(parent, target, settings) {
  assert.equal(
    parent.GITHUB_ACTIONS,
    'true',
    'Runner mode requires GitHub Actions',
  );
  assert.equal(
    parent.GITHUB_EVENT_NAME,
    'workflow_dispatch',
    'Manual dispatch required',
  );
  assert.equal(
    parent.GITHUB_REF,
    'refs/heads/main',
    'Delivery must dispatch from main',
  );
  assert.equal(
    parent.GITHUB_REPOSITORY,
    settings.repository,
    'Foreign repository',
  );
  assert.equal(
    parent.GITHUB_REPOSITORY_ID,
    settings.repositoryId,
    'Foreign repository ID',
  );
  assert.equal(
    parent.GITHUB_REPOSITORY_OWNER_ID,
    settings.ownerId,
    'Foreign owner ID',
  );
  assert.equal(
    parent.GITHUB_WORKFLOW_REF,
    `${settings.repository}/.github/workflows/aws-session.yml@refs/heads/main`,
    'Unexpected delivery workflow',
  );
  const allowed = new Set([
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
    'AWS_SESSION_TOKEN',
    'AWS_REGION',
    'AWS_DEFAULT_REGION',
  ]);
  for (const key of Object.keys(parent))
    if (/^AWS_/i.test(key))
      assert(allowed.has(key), 'Mixed or unexpected runner AWS configuration');
  assert(
    /^ASIA[A-Z0-9]{16}$/.test(parent.AWS_ACCESS_KEY_ID ?? ''),
    'Short-lived runner credentials required',
  );
  assert(
    typeof parent.AWS_SECRET_ACCESS_KEY === 'string' &&
      parent.AWS_SECRET_ACCESS_KEY.length >= 32,
    'Missing temporary secret',
  );
  assert(
    typeof parent.AWS_SESSION_TOKEN === 'string' &&
      parent.AWS_SESSION_TOKEN.length >= 16,
    'Missing temporary session token',
  );
  for (const key of ['AWS_REGION', 'AWS_DEFAULT_REGION'])
    if (parent[key])
      assert(parent[key] === target.region, 'Runner region mismatch');
  return Object.fromEntries(
    ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN'].map(
      (k) => [k, parent[k]],
    ),
  );
}
export function assertRunnerRole(identity, target, settings) {
  assert(identity?.Account === target.accountId, 'Wrong STS account');
  const base = `arn:aws:sts::${target.accountId}:assumed-role/${target.prefix}-github-delivery/`;
  assert(
    typeof identity.Arn === 'string' &&
      identity.Arn.startsWith(base) &&
      /^[A-Za-z0-9+=,.@_-]{2,64}$/.test(identity.Arn.slice(base.length)),
    'Wrong assumed deployment role',
  );
  assert(
    settings.deploymentRoleArn.endsWith(
      `:role/${target.prefix}-github-delivery`,
    ),
  );
}
export function backendConfig(target, settings) {
  return {
    bucket: settings.supportBucket,
    key: stateKey,
    region: target.region,
    encrypt: true,
    use_lockfile: true,
    allowed_account_ids: [target.accountId],
  };
}
export function assertBackend(metadata, target, settings) {
  assert(
    metadata?.backend?.type === 's3',
    'Shared S3 backend connection required',
  );
  const actual = metadata.backend.config;
  for (const [key, value] of Object.entries(backendConfig(target, settings)))
    assert.deepEqual(
      actual?.[key],
      value,
      'Backend differs from reviewed shared state',
    );
  for (const key of [
    'access_key',
    'secret_key',
    'token',
    'profile',
    'endpoints',
    'endpoint',
    'sts_endpoint',
    'iam_endpoint',
    'http_proxy',
    'https_proxy',
    'shared_config_files',
    'shared_credentials_files',
    'shared_credentials_file',
    'skip_credentials_validation',
    'skip_requesting_account_id',
  ])
    assert(
      !actual[key] ||
        (typeof actual[key] === 'object' &&
          Object.values(actual[key]).every((v) => !v)),
      'Unexpected backend authentication/endpoint override',
    );
}
export function stateIdentity(state, lineage, addresses) {
  assert(
    state?.version === 4 && state.lineage === lineage,
    'State lineage mismatch',
  );
  assert(
    Number.isSafeInteger(state.serial) && state.serial >= 0,
    'Invalid state serial',
  );
  assert(Array.isArray(state.resources), 'Missing state resources');
  if (addresses)
    for (const row of state.resources) {
      assert(
        !row.module &&
          row.mode === 'managed' &&
          addresses.has(`${row.type}.${row.name}`),
        'Foreign state resource',
      );
    }
  return {
    lineage: state.lineage,
    serial: state.serial,
    sha256: digest(state),
  };
}
export function assertStateUnchanged(before, current) {
  assert(
    current.lineage === before.lineage && current.serial === before.serial,
    'State changed since plan; prepare and review a fresh plan',
  );
  if (before.object)
    assert.deepEqual(
      current.object,
      before.object,
      'Exact backend state version changed since review',
    );
}
export function assertMigratedState(before, after, lineage) {
  stateIdentity(before, lineage);
  stateIdentity(after, lineage);
  assert(
    after.serial >= before.serial,
    'Migration must not roll state backwards',
  );
  assert.deepEqual(
    after.resources,
    before.resources,
    'Migration changed resource ownership',
  );
  assert.deepEqual(after.outputs, before.outputs, 'Migration changed outputs');
}
export function assertSessionApproval(
  record,
  input,
  current,
  now = Date.now(),
) {
  assert.equal(
    record.status,
    'planned',
    'Plan consumed or interrupted; a fresh plan is required',
  );
  assert(
    now >= record.createdAt &&
      now <= record.expiresAt &&
      record.expiresAt - record.createdAt <= 86400000,
    'Plan expired or timestamp invalid',
  );
  assertStateUnchanged(record.state, current);
  assert(
    input.planSha256 === record.planSha256 &&
      /^[a-f0-9]{64}$/.test(input.planSha256),
    'Exact reviewed plan SHA256 required',
  );
  assert(
    input.fingerprint === record.fingerprint &&
      /^[a-f0-9]{64}$/.test(input.fingerprint),
    'Exact reviewed fingerprint required',
  );
  assert(
    input.targetConfirmation ===
      `${record.target.accountId}/${record.target.region}/${record.target.prefix}`,
    'Exact target confirmation required',
  );
  if (record.operation === 'destroy')
    assert(
      input.cleanupSha256 === record.cleanupSha256 &&
        /^[a-f0-9]{64}$/.test(input.cleanupSha256),
      'Exact cleanup digest required',
    );
}
export function trustedCiRun(run, settings, reference) {
  const match = /^([1-9]\d{0,19}):([1-9]\d{0,3})$/.exec(reference);
  assert(match, 'CI reference must be run-id:attempt');
  assert(
    run.id.toString() === match[1] && run.run_attempt.toString() === match[2],
    'CI run/attempt mismatch',
  );
  assert(
    run.event === 'push' &&
      run.head_branch === 'main' &&
      run.status === 'completed' &&
      run.conclusion === 'success',
    'Successful trusted main-push CI required',
  );
  assert(
    run.repository?.full_name === settings.repository &&
      run.head_repository?.full_name === settings.repository &&
      run.repository.id.toString() === settings.repositoryId &&
      run.head_repository.id.toString() === settings.repositoryId,
    'Foreign CI repository',
  );
  assert.equal(run.path, '.github/workflows/ci.yml', 'Wrong CI workflow');
  assert(/^[a-f0-9]{40}$/.test(run.head_sha), 'Invalid CI revision');
  return run.head_sha;
}
export function checkedCi(run, summary, files, settings, reference) {
  trustedCiRun(run, settings, reference);
  const match = reference.split(':');
  assert(
    summary.revision === run.head_sha &&
      summary.event === 'push' &&
      summary.runId === match[0] &&
      summary.runAttempt === match[1],
    'CI summary identity mismatch',
  );
  assert.equal(summary.node, 'v26.13.1');
  assert.equal(summary.npm, '12.2.3');
  assert.equal(summary.lambdaTarget, 'nodejs24.x/x86_64');
  assert.deepEqual(summary.passed, [
    'npm ci',
    'npm run check',
    'npm run package:lambda:built',
    'npm run check:terraform',
  ]);
  assert.deepEqual(
    Object.keys(files).sort(),
    [...lambdaPaths, 'ci-lambda-summary.json'].sort(),
    'Unexpected CI archive member',
  );
  assert.deepEqual(
    summary.files.map((f) => f.path).sort(),
    [...lambdaPaths].sort(),
    'Wrong package paths',
  );
  for (const row of summary.files) {
    assert(
      row.bytes === files[row.path].length &&
        row.sha256 === sha256(files[row.path]),
      'CI package changed',
    );
    assert.deepEqual(
      Object.keys(safeUnzip(files[row.path], (name) => name === 'handler.cjs')),
      ['handler.cjs'],
      'Invalid Lambda ZIP',
    );
  }
  return run.head_sha;
}
export function safeMember(name) {
  return (
    typeof name === 'string' &&
    name.length < 400 &&
    !name.includes('\\') &&
    !name.includes(':') &&
    !name.includes('\0') &&
    name
      .split('/')
      .every(
        (p) =>
          p &&
          p !== '.' &&
          p !== '..' &&
          !['__proto__', 'constructor', 'prototype'].includes(p),
      )
  );
}
export function safeUnzip(bytes, allowed, max = 100 * 1024 * 1024) {
  const { unzipSync } = createRequire(import.meta.url)('fflate');
  assert(bytes.length <= max, 'Archive exceeds bound');
  let total = 0,
    count = 0;
  return unzipSync(bytes, {
    filter(entry) {
      const directory = entry.name.endsWith('/');
      assert(
        ++count <= 2000 &&
          safeMember(directory ? entry.name.slice(0, -1) : entry.name),
        'Unsafe archive path/count',
      );
      total += entry.originalSize;
      if (directory) return false;
      assert(
        total <= max && allowed(entry.name),
        'Unexpected archive member or size',
      );
      return true;
    },
  });
}
export function reviewedVersions(listing) {
  assert(!listing.IsTruncated, 'Support inventory exceeds bounded review');
  const rows = [
    ...(listing.Versions ?? []).map((v) => ({
      key: v.Key,
      version: v.VersionId,
      marker: false,
      latest: v.IsLatest,
      size: v.Size,
      etag: v.ETag,
    })),
    ...(listing.DeleteMarkers ?? []).map((v) => ({
      key: v.Key,
      version: v.VersionId,
      marker: true,
      latest: v.IsLatest,
    })),
  ];
  validateVersionInventory(rows);
  return rows.sort(compareVersions);
}
const versionIdentity = (row) => `${row.key}\0${row.version}`;
const compareVersions = (a, b) =>
  versionIdentity(a).localeCompare(versionIdentity(b));
const maintenanceLeaseKey = 'sessions/operation-lock.json';
function validateVersionInventory(rows) {
  assert(
    Array.isArray(rows) && rows.length <= 1000,
    'Too many support versions; explicitly review a narrower recovery strategy',
  );
  const seen = new Set(),
    currentByKey = new Map();
  for (const row of rows) {
    assert(
      safeMember(row.key) &&
        (row.key === stateKey ||
          row.key === stateLockKey ||
          ['sessions/operation-lock.json', 'sessions/deployment.json'].includes(
            row.key,
          ) ||
          /^sessions\/run-\d+-\d+\/(?:record\.json|files\/[a-f0-9]{64}\.bin|latest\.json|checkpoints\/[a-f0-9]{64}\.zip|diagnostics\/[a-f0-9]{64}\.json)$/.test(
            row.key,
          )),
      'Unexpected support object; removal stopped',
    );
    assert(
      typeof row.version === 'string' &&
        /^[A-Za-z0-9._+-]{1,1024}$/.test(row.version),
      'Invalid version ID',
    );
    assert(
      typeof row.latest === 'boolean' && typeof row.marker === 'boolean',
      'Current-version metadata required; obtain a fresh verified inventory/backup',
    );
    assert(!seen.has(versionIdentity(row)), 'Duplicate reviewed version');
    seen.add(versionIdentity(row));
    currentByKey.set(
      row.key,
      (currentByKey.get(row.key) ?? 0) + Number(row.latest),
    );
    assert(
      !(row.key === stateLockKey && row.latest && !row.marker),
      'Active Terraform state lock; removal stopped',
    );
  }
  assert(
    [...currentByKey.values()].every((count) => count === 1),
    'Each reviewed key requires exactly one current version or delete marker',
  );
}
export function supportDeletionOrder(rows) {
  validateVersionInventory(rows);
  return [...rows].sort(
    (a, b) =>
      Number(a.key === maintenanceLeaseKey) -
        Number(b.key === maintenanceLeaseKey) ||
      a.key.localeCompare(b.key) ||
      Number(a.latest) - Number(b.latest) ||
      compareVersions(a, b),
  );
}
export function assertSupportBackup(inventory, backup, state, settings) {
  validateVersionInventory(inventory);
  assert(
    state.resources.length === 0 &&
      Object.keys(state.outputs ?? {}).length === 0,
    'Application must be removed before support',
  );
  stateIdentity(state, settings.lineage);
  assert(
    backup.verified === true &&
      backup.inventorySha256 === digest(inventory) &&
      backup.stateSha256 === digest(state),
    'Current verified offline backup required',
  );
  assert(
    backup.bootstrapStateSha256 &&
      backup.files?.length >= inventory.filter((r) => !r.marker).length,
    'Missing bootstrap/recovery backup',
  );
  const lease = inventory.find(
    (row) => row.key === maintenanceLeaseKey && row.latest,
  );
  assert(
    lease &&
      !lease.marker &&
      typeof backup.leaseETag === 'string' &&
      lease.etag === backup.leaseETag,
    'Verified current maintenance lease required',
  );
}
export function remainingVersions(original, removed) {
  validateVersionInventory(original);
  const identities = new Map(
    original.map((row) => [versionIdentity(row), row]),
  );
  const done = new Set();
  for (const row of removed) {
    const id = versionIdentity(row);
    assert(
      identities.has(id) && !done.has(id),
      'Cleanup journal contains an unreviewed or duplicate version',
    );
    assert.deepEqual(
      row,
      identities.get(id),
      'Cleanup journal metadata differs from the reviewed version',
    );
    if (row.latest)
      assert(
        original.every(
          (other) =>
            other.key !== row.key ||
            versionIdentity(other) === id ||
            done.has(versionIdentity(other)),
        ),
        'Current version cannot be removed before its reviewed history',
      );
    if (row.key === maintenanceLeaseKey && row.latest)
      assert(
        done.size === original.length - 1,
        'Current maintenance lease must be the final reviewed deletion',
      );
    done.add(id);
  }
  return original.filter((row) => !done.has(versionIdentity(row)));
}
export function reconcileVersionJournal(original, journal, currentInventory) {
  const removed = [...journal.removed];
  const remaining = remainingVersions(original, removed);
  if (journal.pending) {
    assert.deepEqual(
      journal.pending,
      supportDeletionOrder(remaining)[0],
      'Pending deletion is not the next reviewed safe version',
    );
    if (
      !currentInventory.some(
        (row) => versionIdentity(row) === versionIdentity(journal.pending),
      )
    )
      removed.push(journal.pending);
  }
  assert.deepEqual(
    currentInventory,
    remainingVersions(original, removed),
    'Unexpected versions or unaccounted missing recovery records',
  );
  return removed;
}
