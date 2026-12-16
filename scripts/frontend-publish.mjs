import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import {
  assetManifest,
  digest,
  publicBuildSettings,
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
