import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';

export const hostingAddresses = [
  'aws_s3_bucket.frontend',
  'aws_s3_bucket_public_access_block.frontend',
  'aws_s3_bucket_ownership_controls.frontend',
  'aws_s3_bucket_server_side_encryption_configuration.frontend',
  'aws_s3_bucket_policy.frontend',
  'aws_cloudfront_origin_access_control.frontend',
  'aws_cloudfront_cache_policy.frontend',
  'aws_cloudfront_response_headers_policy.frontend',
  'aws_cloudfront_function.callback',
  'aws_cloudfront_distribution.frontend',
];
export const sha256 = (bytes) =>
  createHash('sha256').update(bytes).digest('hex');
export const digest = (value) => sha256(JSON.stringify(value));
export function frontendBucket(target) {
  const bucket = `${target.prefix}-${target.accountId}-${target.region}-web`;
  assert(bucket.length <= 63, 'Deterministic bucket exceeds S3 length limit');
  return bucket;
}
export function hostingOutputs(out, target) {
  assert.equal(out.frontend_bucket, frontendBucket(target));
  assert.equal(out.frontend_bucket_arn, 'arn:aws:s3:::' + out.frontend_bucket);
  assert(/^E[A-Z0-9]{5,32}$/.test(out.frontend_distribution_id));
  assert.equal(
    out.frontend_distribution_arn,
    `arn:aws:cloudfront::${target.accountId}:distribution/${out.frontend_distribution_id}`,
  );
  assert(/^d[a-z0-9]+\.cloudfront\.net$/.test(out.frontend_domain));
  assert.equal(out.frontend_origin, 'https://' + out.frontend_domain);
  assert.equal(out.frontend_callback_name, target.prefix + '-callback');
  assert(/^E[A-Z0-9]{5,32}$/.test(out.frontend_oac_id));
  for (const key of ['frontend_cache_policy_id', 'frontend_headers_policy_id'])
    assert(/^[a-f0-9-]{36}$/.test(out[key]));
}
export function publicBuildSettings(out) {
  return validatePublicSettings({
    VITE_APP_ORIGIN: out.frontend_origin,
    VITE_API_BASE_URL: '',
    VITE_DEPLOYMENT_ENV: 'aws',
    VITE_AWS_REGION: out.region,
    VITE_COGNITO_POOL_ID: out.pool_id,
    VITE_COGNITO_CLIENT_ID: out.client_id,
    VITE_COGNITO_DOMAIN: out.cognito_domain,
    VITE_HEALTH_SERVICES: 'catalogue,reservation,ticketing',
  });
}
export function validatePublicSettings(env) {
  const keys = [
    'VITE_APP_ORIGIN',
    'VITE_API_BASE_URL',
    'VITE_DEPLOYMENT_ENV',
    'VITE_AWS_REGION',
    'VITE_COGNITO_POOL_ID',
    'VITE_COGNITO_CLIENT_ID',
    'VITE_COGNITO_DOMAIN',
    'VITE_HEALTH_SERVICES',
  ];
  assert.deepEqual(
    Object.keys(env).sort(),
    keys.sort(),
    'Unexpected public build settings',
  );
  assert(/^https:\/\/d[a-z0-9]+\.cloudfront\.net$/.test(env.VITE_APP_ORIGIN));
  assert.equal(env.VITE_API_BASE_URL, '');
  assert.equal(env.VITE_DEPLOYMENT_ENV, 'aws');
  assert(/^[a-z]{2}(?:-[a-z]+){1,2}-[1-9]$/.test(env.VITE_AWS_REGION));
  assert(!/^(cn-|us-gov-|us-iso)/.test(env.VITE_AWS_REGION));
  assert(
    new RegExp(`^${env.VITE_AWS_REGION}_[A-Za-z0-9]+$`).test(
      env.VITE_COGNITO_POOL_ID,
    ),
  );
  assert(/^[a-z0-9]{10,128}$/.test(env.VITE_COGNITO_CLIENT_ID));
  assert(
    new RegExp(
      `^https://eventsphere-[a-z0-9-]+\\.auth\\.${env.VITE_AWS_REGION}\\.amazoncognito\\.com$`,
    ).test(env.VITE_COGNITO_DOMAIN),
  );
  assert.equal(env.VITE_HEALTH_SERVICES, 'catalogue,reservation,ticketing');
  return env;
}
export async function frontendInputs(root) {
  const names = [
    '.npmrc',
    '.node-version',
    '.nvmrc',
    'package.json',
    'package-lock.json',
    'tsconfig.base.json',
    'scripts/aws-deploy.mjs',
    'scripts/aws-safety.mjs',
    'scripts/frontend-safety.mjs',
    'scripts/frontend-publish.mjs',
    'scripts/project-output.mjs',
    'scripts/aws-session.mjs',
    'scripts/delivery-setup.mjs',
    'scripts/session-safety.mjs',
    'scripts/session-store.mjs',
    'scripts/session-diagnostics.mjs',
    '.github/workflows/aws-session.yml',
    'scripts/terraform-graph.mjs',
  ];
  async function walk(relative) {
    for (const entry of await readdir(path.join(root, relative), {
      withFileTypes: true,
    })) {
      if (
        ['node_modules', 'dist', '.vite'].includes(entry.name) ||
        (entry.name.startsWith('.env') && entry.name !== '.env.example')
      )
        continue;
      assert(!entry.isSymbolicLink(), 'Frontend input links forbidden');
      const name = relative + '/' + entry.name;
      if (entry.isDirectory()) await walk(name);
      else if (entry.isFile()) names.push(name);
      else assert.fail('Unexpected frontend input');
    }
  }
  await walk('apps/web');
  const files = [];
  for (const name of names.sort()) {
    const file = path.join(root, name);
    assert(!(await lstat(file)).isSymbolicLink());
    assert.equal(await realpath(file), file, 'Input path redirected');
    files.push({ path: name, sha256: sha256(await readFile(file)) });
  }
  return { sha256: digest(files), files };
}

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
export function assetMetadata(key) {
  assert(
    typeof key === 'string' &&
      key.length < 200 &&
      (key === 'index.html' || /^assets\/[A-Za-z0-9_-]+\.[a-z0-9]+$/.test(key)),
    'Unexpected asset path',
  );
  const contentType = contentTypes[path.posix.extname(key)];
  assert(contentType, 'Unexpected asset type');
  const immutable =
    key.startsWith('assets/') && /-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/.test(key);
  return {
    contentType,
    cacheControl: immutable
      ? 'public,max-age=31536000,immutable'
      : 'no-store,no-cache,must-revalidate',
  };
}
export function validateAssets(files) {
  assert(Array.isArray(files) && files.length > 0 && files.length <= 200);
  assert.equal(files.filter((f) => f.key === 'index.html').length, 1);
  assert.equal(
    new Set(files.map((f) => f.key)).size,
    files.length,
    'Duplicate asset',
  );
  let total = 0;
  for (const file of files) {
    assert.deepEqual(
      { contentType: file.contentType, cacheControl: file.cacheControl },
      assetMetadata(file.key),
    );
    assert(
      Number.isSafeInteger(file.size) &&
        file.size > 0 &&
        file.size <= 10 * 1024 * 1024,
    );
    assert(/^[a-f0-9]{64}$/.test(file.sha256));
    total += file.size;
  }
  assert(total <= 30 * 1024 * 1024, 'Frontend build too large');
  return files;
}
export function publicationOrder(files) {
  validateAssets(files);
  return [...files].sort(
    (a, b) =>
      Number(a.key === 'index.html') - Number(b.key === 'index.html') ||
      a.key.localeCompare(b.key),
  );
}
export async function assetManifest(directory) {
  const files = [];
  const base = await realpath(directory);
  assert.equal(base, path.resolve(directory), 'Build directory redirected');
  async function walk(relative = '') {
    for (const entry of await readdir(path.join(base, relative), {
      withFileTypes: true,
    })) {
      const key = relative ? relative + '/' + entry.name : entry.name;
      assert(!entry.isSymbolicLink(), 'Asset links forbidden');
      if (entry.isDirectory()) {
        assert.equal(key, 'assets', 'Unexpected build directory');
        await walk(key);
      } else {
        assert(entry.isFile(), 'Unexpected build member');
        const metadata = assetMetadata(key),
          bytes = await readFile(path.join(base, key));
        files.push({
          key,
          size: bytes.length,
          sha256: sha256(bytes),
          ...metadata,
        });
      }
    }
  }
  await walk();
  return publicationOrder(files);
}
export const invalidationPaths = [
  '/',
  '/index.html',
  '/auth/callback',
  '/organiser',
  '/my-bookings',
  '/register',
];
export const hostingScope = {
  build: 'reviewed web workspace only; fresh validated owned outputs',
  upload:
    'manifest files only; assets before index.html; retain old hashed assets',
  invalidationPaths,
  maxInvalidations: 1,
  deleteObjects: false,
};

export function assertHostingConfig(files) {
  const source = files['frontend.tf'];
  assert(source, 'Hosting configuration missing');
  const distribution = source
    .split('resource "aws_cloudfront_distribution" "frontend" {')[1]
    ?.split('\nresource ')[0];
  assert(
    distribution &&
      !/aws_api_gateway_(?:deployment|stage)|aws_cognito|aws_lambda|depends_on|custom_error_response|logging_config|web_acl_id|acm_certificate_arn|aliases\s*=/.test(
        distribution,
      ),
    'Distribution must stay independent of deployed API/identity and preserve errors',
  );
  for (const expression of [
    /force_destroy\s*=\s*false/,
    /retain_on_delete\s*=\s*false/,
    /wait_for_deployment\s*=\s*true/,
    /signing_behavior\s*=\s*"always"/,
    /signing_protocol\s*=\s*"sigv4"/,
    /object_ownership\s*=\s*"BucketOwnerEnforced"/,
    /sse_algorithm\s*=\s*"AES256"/,
    /min_ttl\s*=\s*0/,
    /default_ttl\s*=\s*0/,
    /query_string_behavior\s*=\s*"none"/,
    /cookie_behavior\s*=\s*"none"/,
    /header_behavior\s*=\s*"none"/,
    /referrer_policy\s*=\s*"no-referrer"/,
    /origin_path\s*=\s*"\/pilot"/,
    /cloudfront_default_certificate\s*=\s*true/,
    /domain_name\s*=\s*aws_s3_bucket.frontend.bucket_regional_domain_name/,
    /"AWS:SourceArn"\s*=\s*aws_cloudfront_distribution.frontend.arn/,
    /Action\s*=\s*"s3:GetObject"/,
    /"aws:SecureTransport"\s*=\s*"false"/,
    /code\s*=\s*file\("\$\{path.module\}\/callback.js"\)/,
  ])
    assert(
      expression.test(source),
      'Hosting isolation invariant missing: ' + expression,
    );
  for (const flag of [
    'block_public_acls',
    'block_public_policy',
    'ignore_public_acls',
    'restrict_public_buckets',
  ])
    assert(new RegExp(flag + '\\s*=\\s*true').test(source));
  const api = distribution
    .split('ordered_cache_behavior {')[1]
    ?.split('\n  restrictions')[0];
  assert(
    api?.includes('4135ea2d-6df8-44a3-9df3-4b5a84be39ad') &&
      api.includes('b689b0a8-53d0-40ab-baf2-68738e2966ac') &&
      /viewer_protocol_policy\s*=\s*"https-only"/.test(api) &&
      /path_pattern\s*=\s*"\/api\/\*"/.test(api) &&
      !api.includes('function_association'),
  );
  const client = files['main.tf']
    .split('resource "aws_cognito_user_pool_client" "spa" {')[1]
    ?.split('\nresource ')[0];
  assert(
    client?.includes('${local.frontend_origin}/auth/callback') &&
      client.includes('${local.frontend_origin}/'),
  );
}

export function hostingName(resource, target) {
  if (!hostingAddresses.includes(resource.address)) return undefined;
  if (resource.type === 'aws_s3_bucket')
    return ['bucket', frontendBucket(target)];
  if (resource.type === 'aws_cloudfront_distribution')
    return ['comment', target.prefix + '-web'];
  if (resource.type.startsWith('aws_cloudfront_'))
    return [
      'name',
      target.prefix + (resource.name === 'callback' ? '-callback' : '-web'),
    ];
  // Bucket-dependent IDs can be unknown on creation; the exact references are fingerprinted.
  return undefined;
}

export function reviewHostingResource(resource, target) {
  if (!hostingAddresses.includes(resource.address)) return;
  const value = resource.change.after;
  if (!value) return;
  if (value.bucket) assert.equal(value.bucket, frontendBucket(target));
  if (resource.type === 'aws_s3_bucket')
    assert.equal(value.force_destroy, false);
  if (resource.type === 'aws_cloudfront_distribution') {
    assert.equal(value.retain_on_delete, false);
    assert.equal(value.wait_for_deployment, true);
    assert.equal(value.price_class, 'PriceClass_100');
    assert.equal(value.custom_error_response?.length ?? 0, 0);
    assert.equal(value.aliases?.length ?? 0, 0);
    assert.equal(value.ordered_cache_behavior.length, 1);
    const api = value.ordered_cache_behavior[0];
    assert.equal(api.path_pattern, '/api/*');
    assert.equal(api.cache_policy_id, '4135ea2d-6df8-44a3-9df3-4b5a84be39ad');
    assert.equal(
      api.origin_request_policy_id,
      'b689b0a8-53d0-40ab-baf2-68738e2966ac',
    );
    assert.equal(api.viewer_protocol_policy, 'https-only');
    assert.equal(api.function_association?.length ?? 0, 0);
  }
}

export function exactCleanup(actual, retained) {
  assert(
    Array.isArray(actual) && actual.length <= 1000,
    'Unbounded bucket inventory',
  );
  const byKey = new Map(retained.map((r) => [r.key, r]));
  assert.equal(new Set(actual.map((r) => r.key)).size, actual.length);
  for (const row of actual) {
    assetMetadata(row.key);
    assert.deepEqual(
      row,
      byKey.get(row.key),
      'Unexpected or changed bucket object; review required',
    );
  }
  return [...actual].sort((a, b) => a.key.localeCompare(b.key));
}
