import assert from 'node:assert/strict';
import { readFile, writeFile, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import {
  assetManifest,
  digest,
  sha256,
  publicBuildSettings,
  publicationOrder,
  validateAssets,
  exactCleanup,
  invalidationPaths,
  hostingScope,
} from './frontend-safety.mjs';

const execute = promisify(execFile);
export async function buildFrontend(root, env, out) {
  const settings = publicBuildSettings(out);
  const require = createRequire(path.join(root, 'apps/web/package.json'));
  const vite = path.join(
    path.dirname(require.resolve('vite/package.json')),
    'bin/vite.js',
  );
  // Vite's hosted mode also disables .env loading and checks the exact key allowlist.
  const clean = Object.fromEntries(
    Object.entries(env).filter(
      ([k]) =>
        !/^(VITE_|AWS_|TF_|BOTO|DEPLOYMENT_|COGNITO_|CATALOGUE_|RESERVATION_|TICKETING_|EVENTSPHERE_|NODE_OPTIONS$)/i.test(
          k,
        ),
    ),
  );
  await execute(process.execPath, [vite, 'build', '--mode', 'production'], {
    cwd: path.join(root, 'apps/web'),
    windowsHide: true,
    timeout: 120000,
    env: { ...clean, EVENTSPHERE_HOSTED_BUILD: '1', ...settings },
    maxBuffer: 1024 * 1024,
  });
  const files = await assetManifest(path.join(root, 'apps/web/dist'));
  return { settings, publicInputSha256: digest(settings), files };
}

export async function assertHostingReady(aws, out, target) {
  const distribution = (
    await aws([
      'cloudfront',
      'get-distribution',
      '--id',
      out.frontend_distribution_id,
    ])
  ).Distribution;
  const c = distribution?.DistributionConfig;
  assert.equal(distribution?.ARN, out.frontend_distribution_arn);
  assert.equal(distribution?.DomainName, out.frontend_domain);
  assert.equal(distribution?.Status, 'Deployed', 'Distribution not ready');
  assert.equal(c?.Enabled, true);
  assert.equal(c?.Comment, target.prefix + '-web');
  assert.equal(c?.Origins?.Quantity, 2);
  const origin = c.Origins.Items.find((r) => r.Id === 'static');
  assert.equal(
    origin?.DomainName,
    `${out.frontend_bucket}.s3.${target.region}.amazonaws.com`,
  );
  assert.equal(origin?.OriginAccessControlId, out.frontend_oac_id);
  const api = c.Origins.Items.find((r) => r.Id === 'api');
  assert.equal(
    api?.DomainName,
    `${out.api_id}.execute-api.${target.region}.amazonaws.com`,
  );
  assert.equal(api?.OriginPath, '/pilot');
  assert.equal(api?.CustomOriginConfig?.OriginProtocolPolicy, 'https-only');
  assert.equal(c.CacheBehaviors?.Quantity, 1);
  const behavior = c.CacheBehaviors.Items[0];
  assert.equal(behavior.PathPattern, '/api/*');
  assert.equal(behavior.TargetOriginId, 'api');
  assert.equal(behavior.ViewerProtocolPolicy, 'https-only');
  assert.equal(behavior.CachePolicyId, '4135ea2d-6df8-44a3-9df3-4b5a84be39ad');
  assert.equal(
    behavior.OriginRequestPolicyId,
    'b689b0a8-53d0-40ab-baf2-68738e2966ac',
  );
  assert.equal(behavior.FunctionAssociations?.Quantity ?? 0, 0);
  assert.equal(c.CustomErrorResponses?.Quantity ?? 0, 0);
  assert.equal(
    c.DefaultCacheBehavior?.CachePolicyId,
    out.frontend_cache_policy_id,
  );
  const oac = (
    await aws([
      'cloudfront',
      'get-origin-access-control',
      '--id',
      out.frontend_oac_id,
    ])
  ).OriginAccessControl?.OriginAccessControlConfig;
  assert.equal(oac?.Name, target.prefix + '-web');
  assert.equal(oac?.SigningBehavior, 'always');
  assert.equal(oac?.SigningProtocol, 'sigv4');
  const cache = (
    await aws([
      'cloudfront',
      'get-cache-policy',
      '--id',
      out.frontend_cache_policy_id,
    ])
  ).CachePolicy?.CachePolicyConfig;
  assert.equal(cache?.MinTTL, 0);
  assert.equal(cache?.DefaultTTL, 0);
  const bucket = await aws([
    's3api',
    'get-bucket-location',
    '--bucket',
    out.frontend_bucket,
    '--expected-bucket-owner',
    target.accountId,
  ]);
  assert.equal(bucket.LocationConstraint ?? 'us-east-1', target.region);
  const versioning = await aws([
    's3api',
    'get-bucket-versioning',
    '--bucket',
    out.frontend_bucket,
    '--expected-bucket-owner',
    target.accountId,
  ]);
  assert(
    !versioning.Status,
    'Versioned bucket requires a separate reviewed lifecycle',
  );
  const ownership = (
    await aws([
      's3api',
      'get-bucket-ownership-controls',
      '--bucket',
      out.frontend_bucket,
      '--expected-bucket-owner',
      target.accountId,
    ])
  ).OwnershipControls;
  assert.deepEqual(ownership?.Rules, [
    { ObjectOwnership: 'BucketOwnerEnforced' },
  ]);
  const encryption = (
    await aws([
      's3api',
      'get-bucket-encryption',
      '--bucket',
      out.frontend_bucket,
      '--expected-bucket-owner',
      target.accountId,
    ])
  ).ServerSideEncryptionConfiguration;
  assert.equal(encryption?.Rules?.length, 1);
  assert.equal(
    encryption.Rules[0].ApplyServerSideEncryptionByDefault.SSEAlgorithm,
    'AES256',
  );
  const block = (
    await aws([
      's3api',
      'get-public-access-block',
      '--bucket',
      out.frontend_bucket,
      '--expected-bucket-owner',
      target.accountId,
    ])
  ).PublicAccessBlockConfiguration;
  assert.deepEqual(block, {
    BlockPublicAcls: true,
    IgnorePublicAcls: true,
    BlockPublicPolicy: true,
    RestrictPublicBuckets: true,
  });
  const policy = JSON.parse(
    (
      await aws([
        's3api',
        'get-bucket-policy',
        '--bucket',
        out.frontend_bucket,
        '--expected-bucket-owner',
        target.accountId,
      ])
    ).Policy,
  );
  const allows = policy.Statement.filter((s) => s.Effect === 'Allow');
  assert.equal(allows.length, 1);
  assert.equal(allows[0].Principal.Service, 'cloudfront.amazonaws.com');
  assert.equal(allows[0].Action, 's3:GetObject');
  assert.equal(allows[0].Resource, out.frontend_bucket_arn + '/*');
  assert.equal(
    allows[0].Condition.StringEquals['AWS:SourceArn'],
    out.frontend_distribution_arn,
  );
  const client = (
    await aws([
      'cognito-idp',
      'describe-user-pool-client',
      '--user-pool-id',
      out.pool_id,
      '--client-id',
      out.client_id,
    ])
  ).UserPoolClient;
  assert.deepEqual(
    [...client.CallbackURLs].sort(),
    [
      'http://localhost:5173/auth/callback',
      out.frontend_origin + '/auth/callback',
    ].sort(),
  );
  assert.deepEqual(
    [...client.LogoutURLs].sort(),
    ['http://localhost:5173/', out.frontend_origin + '/'].sort(),
  );
  assert(!client.ClientSecret);
  await aws([
    'apigateway',
    'get-stage',
    '--rest-api-id',
    out.api_id,
    '--stage-name',
    'pilot',
  ]);
  for (const name of ['attendee', 'organiser', 'venue-staff']) {
    const group = (
      await aws([
        'cognito-idp',
        'get-group',
        '--user-pool-id',
        out.pool_id,
        '--group-name',
        name,
      ])
    ).Group;
    assert.equal(group?.GroupName, name);
    assert.equal(group?.UserPoolId, out.pool_id);
  }
}

export async function publishFrontend({
  root,
  env,
  out,
  target,
  aws,
  directory,
  fingerprint,
  checkFingerprint,
  scope,
  build = buildFrontend,
  ready = assertHostingReady,
  persist = async () => {},
}) {
  assert.deepEqual(scope, hostingScope, 'Hosting operations not approved');
  await checkFingerprint();
  await ready(aws, out, target);
  const built = await build(root, env, out);
  await checkFingerprint();
  const manifest = {
    version: 1,
    bucket: out.frontend_bucket,
    distributionId: out.frontend_distribution_id,
    fingerprint,
    ...built,
  };
  const manifestSha256 = digest(manifest);
  const file = path.join(directory, `frontend-${manifestSha256}.json`);
  for (const name of (await readdir(directory)).filter((n) =>
    /^frontend-[a-f0-9]{64}\.json$/.test(n),
  )) {
    const prior = JSON.parse(
      await readFile(path.join(directory, name), 'utf8'),
    );
    if (prior.fingerprint === fingerprint)
      assert.equal(
        name,
        path.basename(file),
        'This approval already binds a different public build; fresh review required',
      );
  }
  // Retrying a partly completed publication resumes this exact build/journal.
  let journal;
  try {
    journal = JSON.parse(await readFile(file + '.journal.json', 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (journal) assert.equal(journal.manifestSha256, manifestSha256);
  else
    journal = {
      manifestSha256,
      verified: [],
      invalidationAttempted: false,
      complete: false,
    };
  await writeFile(file, JSON.stringify(manifest, null, 2) + '\n');
  const save = async () => {
    await writeFile(
      file + '.journal.json',
      JSON.stringify(journal, null, 2) + '\n',
    );
    await persist();
  };
  await save();
  try {
    for (const row of publicationOrder(manifest.files)) {
      await checkFingerprint();
      const source = path.join(root, 'apps/web/dist', row.key);
      assert.equal(await realpath(source), source, 'Upload path redirected');
      const bytes = await readFile(source);
      assert.equal(sha256(bytes), row.sha256, 'Build changed before upload');
      const checksum = Buffer.from(row.sha256, 'hex').toString('base64');
      await aws([
        's3api',
        'put-object',
        '--bucket',
        out.frontend_bucket,
        '--expected-bucket-owner',
        target.accountId,
        '--key',
        row.key,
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
      await verifyObject(aws, out, target, row);
      if (!journal.verified.includes(row.key)) journal.verified.push(row.key);
      await save();
    }
    if (!journal.invalidationAttempted) {
      // Persist before the call: a lost response never authorises another batch.
      journal.invalidationAttempted = true;
      await save();
      const batch = path.join(
        directory,
        `frontend-${manifestSha256}.invalidation.json`,
      );
      await writeFile(
        batch,
        JSON.stringify({
          CallerReference: 'eventsphere-' + manifestSha256,
          Paths: {
            Quantity: invalidationPaths.length,
            Items: invalidationPaths,
          },
        }),
      );
      const result = await aws([
        'cloudfront',
        'create-invalidation',
        '--distribution-id',
        out.frontend_distribution_id,
        '--invalidation-batch',
        'file://' + batch,
      ]);
      journal.invalidationId = result.Invalidation.Id;
      await save();
    }
    assert(
      journal.invalidationId,
      'Invalidation response uncertain; inspect retained journal before any retry',
    );
    const status = await aws([
      'cloudfront',
      'get-invalidation',
      '--distribution-id',
      out.frontend_distribution_id,
      '--id',
      journal.invalidationId,
    ]);
    journal.invalidationStatus = status.Invalidation.Status;
    journal.complete = journal.invalidationStatus === 'Completed';
    await save();
    return {
      manifestSha256,
      files: manifest.files.length,
      bytes: manifest.files.reduce((s, f) => s + f.size, 0),
      complete: journal.complete,
      invalidationStatus: journal.invalidationStatus,
    };
  } catch (error) {
    journal.failed = true;
    await save();
    throw new Error(
      'Frontend publication incomplete; retain exact manifest/journal and inspect partial results. ' +
        error.message,
      { cause: error },
    );
  }
}

async function verifyObject(aws, out, target, row) {
  const head = await aws([
    's3api',
    'head-object',
    '--bucket',
    out.frontend_bucket,
    '--expected-bucket-owner',
    target.accountId,
    '--key',
    row.key,
    '--checksum-mode',
    'ENABLED',
  ]);
  assert.equal(head.ContentLength, row.size);
  assert.equal(head.ContentType, row.contentType);
  assert.equal(head.CacheControl, row.cacheControl);
  assert.equal(
    head.ChecksumSHA256,
    Buffer.from(row.sha256, 'hex').toString('base64'),
    'S3 checksum mismatch',
  );
}

export async function cleanupInventory(aws, out, target, history) {
  const versioning = await aws(
    [
      's3api',
      'get-bucket-versioning',
      '--bucket',
      out.frontend_bucket,
      '--expected-bucket-owner',
      target.accountId,
    ],
    { allowMissing: true },
  );
  if (!versioning) return [];
  assert(
    !versioning.Status,
    'Versioned bucket requires separate exact version review',
  );
  const known = new Map();
  for (const name of (await readdir(history))
    .filter((n) => /^frontend-[a-f0-9]{64}\.json$/.test(n))
    .sort()) {
    const file = path.join(history, name);
    assert.equal(await realpath(file), file);
    const manifest = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(
      digest(manifest),
      name.slice(9, -5),
      'Retained manifest changed',
    );
    assert.equal(manifest.bucket, out.frontend_bucket);
    assert.equal(manifest.distributionId, out.frontend_distribution_id);
    validateAssets(manifest.files);
    for (const row of manifest.files) {
      const previous = known.get(row.key) ?? [];
      previous.push(row);
      known.set(row.key, previous);
    }
  }
  const listed = await aws([
    's3api',
    'list-objects-v2',
    '--bucket',
    out.frontend_bucket,
    '--expected-bucket-owner',
    target.accountId,
    '--max-keys',
    '1000',
    '--no-paginate',
  ]);
  assert(!listed.IsTruncated, 'Bucket inventory exceeds bounded cleanup');
  const actual = [];
  for (const item of listed.Contents ?? []) {
    const head = await aws([
      's3api',
      'head-object',
      '--bucket',
      out.frontend_bucket,
      '--expected-bucket-owner',
      target.accountId,
      '--key',
      item.Key,
      '--checksum-mode',
      'ENABLED',
    ]);
    const row = (known.get(item.Key) ?? []).find(
      (r) =>
        r.size === head.ContentLength &&
        r.contentType === head.ContentType &&
        r.cacheControl === head.CacheControl &&
        Buffer.from(r.sha256, 'hex').toString('base64') === head.ChecksumSHA256,
    );
    assert(row, 'Unexpected or changed object; no deletion authorised');
    actual.push(row);
  }
  return exactCleanup(actual, actual);
}

export async function deleteFrontendObjects(
  aws,
  out,
  target,
  reviewed,
  history,
  save,
) {
  const actual = await cleanupInventory(aws, out, target, history);
  assert.deepEqual(actual, reviewed, 'Bucket changed since destroy review');
  // Validate the complete inventory before the first deletion.
  const journal = {
    bucket: out.frontend_bucket,
    inventorySha256: digest(reviewed),
    deleted: [],
  };
  await save(journal);
  for (const row of reviewed) {
    await verifyObject(aws, out, target, row);
    await aws([
      's3api',
      'delete-object',
      '--bucket',
      out.frontend_bucket,
      '--expected-bucket-owner',
      target.accountId,
      '--key',
      row.key,
    ]);
    journal.deleted.push(row.key);
    await save(journal);
  }
  assert.deepEqual(await cleanupInventory(aws, out, target, history), []);
}
