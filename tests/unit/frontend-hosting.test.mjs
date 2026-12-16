import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  readFile,
  writeFile,
  mkdir,
  mkdtemp,
  rm,
  symlink,
} from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { OidcClient } from 'oidc-client-ts';
import {
  publicAuth,
  applicationOrigin,
  assertApplicationOrigin,
  authSettings,
  logoutUrl,
  finishSignIn,
} from '../../apps/web/src/lib/auth.ts';
import {
  assetMetadata,
  validateAssets,
  publicationOrder,
  assetManifest,
  publicBuildSettings,
  validatePublicSettings,
  hostingOutputs,
  frontendBucket,
} from '../../scripts/frontend-safety.mjs';
import { assertHostingReady } from '../../scripts/frontend-publish.mjs';
import { projectOutput } from '../../scripts/project-output.mjs';
import { assertAwsConfig } from '../../scripts/aws-safety.mjs';
const target = {
  accountId: '123456789012',
  region: 'ap-south-1',
  prefix: 'eventsphere-unit-pilot',
};
const out = {
  region: target.region,
  pool_id: 'ap-south-1_UnitPool',
  client_id: 'unitpublicclient123',
  cognito_domain:
    'https://eventsphere-unit-pilot.auth.ap-south-1.amazoncognito.com',
  frontend_origin: 'https://dunit123.cloudfront.net',
  frontend_domain: 'dunit123.cloudfront.net',
  frontend_distribution_id: 'EUNIT12345',
  frontend_oac_id: 'EUNIT12346',
  frontend_cache_policy_id: '11111111-1111-4111-8111-111111111111',
  frontend_headers_policy_id: '22222222-2222-4222-8222-222222222222',
  frontend_callback_name: target.prefix + '-callback',
  frontend_distribution_arn: `arn:aws:cloudfront::${target.accountId}:distribution/EUNIT12345`,
  frontend_bucket: frontendBucket(target),
  frontend_bucket_arn: 'arn:aws:s3:::' + frontendBucket(target),
};
function storage() {
  const data = new Map();
  return {
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
}
async function temporary(t) {
  const parent = path.resolve('.local/verification');
  await mkdir(parent, { recursive: true });
  const directory = await mkdtemp(path.join(parent, 'hosting-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
test('hosted and localhost origins retain PKCE/state/nonce, exact redirects and origin-separated pending data', async () => {
  for (const origin of ['http://localhost:5173', out.frontend_origin]) {
    const settings = { ...publicBuildSettings(out), VITE_APP_ORIGIN: origin };
    const config = publicAuth(settings),
      store = storage();
    store.setItem('eventsphere.pending.fixture', 'booking');
    store.setItem('eventsphere.pending-entry.fixture', 'entry');
    const client = new OidcClient(authSettings(config, store));
    const request = new URL(
      (await client.createSigninRequest({ nonce: crypto.randomUUID() })).url,
    );
    assert.equal(
      request.searchParams.get('redirect_uri'),
      origin + '/auth/callback',
    );
    assert.equal(request.searchParams.get('code_challenge_method'), 'S256');
    for (const key of ['state', 'nonce', 'code_challenge'])
      assert(request.searchParams.get(key));
    assert.equal(
      new URL(logoutUrl(config)).searchParams.get('logout_uri'),
      origin + '/',
    );
    assert.equal(store.getItem('eventsphere.pending.fixture'), 'booking');
    assert.equal(store.getItem('eventsphere.pending-entry.fixture'), 'entry');
    assert.equal(storage().getItem('eventsphere.pending.fixture'), null);
    assertApplicationOrigin(config, origin);
    assert.throws(() =>
      assertApplicationOrigin(config, 'https://dother.cloudfront.net'),
    );
  }
  let calls = 0;
  const manager = {
    signinRedirectCallback: async () => {
      calls++;
      return {};
    },
  };
  const callback =
    out.frontend_origin + '/auth/callback?state=synthetic-hosted';
  const first = finishSignIn(manager, callback);
  assert.equal(finishSignIn(manager, callback), first);
  await first;
  assert.equal(calls, 1);
});

test('auth and build validation reject arbitrary origins, injected return URLs, absolute APIs and extra public values', () => {
  for (const bad of [
    'https://example.com',
    'https://dunit.cloudfront.net/',
    'https://dunit.cloudfront.net/auth/callback',
    'https://dunit.cloudfront.net?return=https://evil.test',
    'https://user@dunit.cloudfront.net',
    'https://dunit.cloudfront.net#x',
    'http://dunit.cloudfront.net',
    'http://127.0.0.1:5173',
    'https://dunit.cloudfront.net.evil.test',
    '//dunit.cloudfront.net',
  ])
    assert.throws(() => applicationOrigin(bad), bad);
  const env = publicBuildSettings(out);
  assert.throws(() =>
    validatePublicSettings({ ...env, VITE_TOKEN: 'synthetic' }),
  );
  assert.throws(() =>
    validatePublicSettings({
      ...env,
      VITE_API_BASE_URL: 'https://example.com',
    }),
  );
  assert.throws(() =>
    publicAuth({ ...env, VITE_API_BASE_URL: 'https://example.com' }),
  );
});

test('actual edge function rewrites only exact static GET/HEAD application pages and preserves browser query', async () => {
  const context = vm.createContext({});
  vm.runInContext(await readFile('infra/aws/callback.js', 'utf8'), context);
  for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'DELETE'])
    for (const uri of [
      '/auth/callback',
      '/organiser',
      '/my-bookings',
      '/register',
      '/register/',
      '/register/extra',
      '/organiser/',
      '/my-bookings/',
      '/organiser/extra',
      '/auth/callback/',
      '/auth/callback/extra',
      '/',
      '/missing.js',
      '/api/v1/reservation/reservations',
      '/api/missing',
      '/%61uth/callback',
    ]) {
      const request = {
        method,
        uri,
        querystring: { state: { value: 'synthetic' } },
      };
      const response = context.handler({ request });
      assert.equal(response, request);
      assert.equal(
        response.uri,
        ['GET', 'HEAD'].includes(method) &&
          [
            '/auth/callback',
            '/organiser',
            '/my-bookings',
            '/register',
          ].includes(uri)
          ? '/index.html'
          : uri,
      );
      assert.equal(response.querystring.state.value, 'synthetic');
    }
});

test('owned frontend outputs bind bucket/account, distribution ARN/domain/origin and callback name', () => {
  hostingOutputs(out, target);
  for (const [key, value] of [
    ['frontend_bucket', 'another-bucket'],
    [
      'frontend_distribution_arn',
      out.frontend_distribution_arn.replace('EUNIT12345', 'EOTHER1234'),
    ],
    ['frontend_origin', 'https://dother.cloudfront.net'],
    ['frontend_callback_name', 'other-callback'],
  ])
    assert.throws(() => hostingOutputs({ ...out, [key]: value }, target));
  assert.throws(() => frontendBucket({ ...target, prefix: 'x'.repeat(60) }));
});

test('deployed hosting readiness binds actual origin/cache/OAC/bucket/client/group settings and rejects drift', async () => {
  const liveOut = { ...out, api_id: 'unitapi' };
  const distribution = {
    ARN: out.frontend_distribution_arn,
    DomainName: out.frontend_domain,
    Status: 'Deployed',
    DistributionConfig: {
      Enabled: true,
      Comment: target.prefix + '-web',
      Origins: {
        Quantity: 2,
        Items: [
          {
            Id: 'static',
            DomainName: `${out.frontend_bucket}.s3.${target.region}.amazonaws.com`,
            OriginAccessControlId: out.frontend_oac_id,
          },
          {
            Id: 'api',
            DomainName: 'unitapi.execute-api.ap-south-1.amazonaws.com',
            OriginPath: '/pilot',
            CustomOriginConfig: { OriginProtocolPolicy: 'https-only' },
          },
        ],
      },
      DefaultCacheBehavior: { CachePolicyId: out.frontend_cache_policy_id },
      CacheBehaviors: {
        Quantity: 1,
        Items: [
          {
            PathPattern: '/api/*',
            TargetOriginId: 'api',
            ViewerProtocolPolicy: 'https-only',
            CachePolicyId: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad',
            OriginRequestPolicyId: 'b689b0a8-53d0-40ab-baf2-68738e2966ac',
          },
        ],
      },
    },
  };
  let current = distribution;
  const aws = async (args) => {
    switch (args[1]) {
      case 'get-distribution':
        return { Distribution: current };
      case 'get-origin-access-control':
        return {
          OriginAccessControl: {
            OriginAccessControlConfig: {
              Name: target.prefix + '-web',
              SigningBehavior: 'always',
              SigningProtocol: 'sigv4',
            },
          },
        };
      case 'get-cache-policy':
        return {
          CachePolicy: { CachePolicyConfig: { MinTTL: 0, DefaultTTL: 0 } },
        };
      case 'get-bucket-location':
        return { LocationConstraint: target.region };
      case 'get-bucket-versioning':
        return {};
      case 'get-bucket-ownership-controls':
        return {
          OwnershipControls: {
            Rules: [{ ObjectOwnership: 'BucketOwnerEnforced' }],
          },
        };
      case 'get-bucket-encryption':
        return {
          ServerSideEncryptionConfiguration: {
            Rules: [
              {
                ApplyServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' },
              },
            ],
          },
        };
      case 'get-public-access-block':
        return {
          PublicAccessBlockConfiguration: {
            BlockPublicAcls: true,
            IgnorePublicAcls: true,
            BlockPublicPolicy: true,
            RestrictPublicBuckets: true,
          },
        };
      case 'get-bucket-policy':
        return {
          Policy: JSON.stringify({
            Statement: [
              {
                Effect: 'Allow',
                Principal: { Service: 'cloudfront.amazonaws.com' },
                Action: 's3:GetObject',
                Resource: out.frontend_bucket_arn + '/*',
                Condition: {
                  StringEquals: {
                    'AWS:SourceArn': out.frontend_distribution_arn,
                  },
                },
              },
            ],
          }),
        };
      case 'describe-user-pool-client':
        return {
          UserPoolClient: {
            CallbackURLs: [
              'http://localhost:5173/auth/callback',
              out.frontend_origin + '/auth/callback',
            ],
            LogoutURLs: ['http://localhost:5173/', out.frontend_origin + '/'],
          },
        };
      case 'get-stage':
        return {};
      case 'get-group':
        return { Group: { GroupName: args.at(-1), UserPoolId: out.pool_id } };
      default:
        assert.fail('Unexpected readiness operation');
    }
  };
  await assertHostingReady(aws, liveOut, target);
  for (const mutate of [
    (d) => {
      d.Status = 'InProgress';
    },
    (d) => {
      d.DistributionConfig.Origins.Items[1].OriginPath = '/pilot/pilot';
    },
    (d) => {
      d.DistributionConfig.Origins.Items[1].DomainName = 'wrong.example.com';
    },
    (d) => {
      d.DistributionConfig.CacheBehaviors.Items[0].CachePolicyId =
        out.frontend_cache_policy_id;
    },
    (d) => {
      d.DistributionConfig.CacheBehaviors.Items[0].FunctionAssociations = {
        Quantity: 1,
      };
    },
  ]) {
    current = structuredClone(distribution);
    mutate(current);
    await assert.rejects(assertHostingReady(aws, liveOut, target));
  }
});

test('asset manifests enforce exact roots, types, bounds, duplicates, cache metadata and shell-last publication', async (t) => {
  const root = await temporary(t);
  await mkdir(path.join(root, 'assets'));
  await writeFile(path.join(root, 'index.html'), '<html></html>');
  await writeFile(path.join(root, 'assets/app-abcdefgh.js'), 'const ok=true;');
  const rows = await assetManifest(root);
  assert.equal(rows.at(-1).key, 'index.html');
  assert.match(rows.at(-1).cacheControl, /no-store/);
  assert.match(rows[0].cacheControl, /immutable/);
  for (const key of [
    '../index.html',
    '/index.html',
    'assets/../index.html',
    'assets/a%2fb.js',
    'assets/nested/a.js',
    '.env',
    'source.zip',
    'assets/map.js.map',
    'AWS_PLAN_MANIFEST.json',
  ])
    assert.throws(() => assetMetadata(key));
  assert.throws(() => validateAssets([...rows, rows[0]]));
  assert.throws(() =>
    validateAssets(rows.map((r) => ({ ...r, size: 11 * 1024 * 1024 }))),
  );
  assert.throws(() =>
    validateAssets(rows.map((r) => ({ ...r, cacheControl: 'public' }))),
  );
  assert.equal(publicationOrder([...rows].reverse()).at(-1).key, 'index.html');
  await writeFile(path.join(root, 'private.txt'), 'fixture');
  await assert.rejects(assetManifest(root));
});

test('output directories reject traversal, absolute and linked paths', async (t) => {
  const root = await temporary(t);
  for (const value of [
    '../outside',
    'docs/phases/phase-08/../oops',
    'C:/outside',
    '/outside',
    '.local/aws',
  ])
    await assert.rejects(projectOutput(root, value));
  const directory = await projectOutput(root, 'docs/phases/phase-08/A/stage-a');
  assert(directory.startsWith(root + path.sep));
  const linked = path.join(root, 'docs/phases/phase-09');
  await symlink(directory, linked, 'junction');
  await assert.rejects(projectOutput(root, 'docs/phases/phase-09/evidence'));
});

test('hosting config keeps API cache disabled, drops viewer Host, confines rewrite and rejects unsafe graph/cache changes', async () => {
  const files = Object.fromEntries(
    await Promise.all(
      [
        'frontend.tf',
        'main.tf',
        'outputs.tf',
        'providers.tf',
        'variables.tf',
        'versions.tf',
      ].map(async (name) => [
        name,
        await readFile('infra/aws/' + name, 'utf8'),
      ]),
    ),
  );
  assertAwsConfig(files);
  for (const [from, to] of [
    [
      '4135ea2d-6df8-44a3-9df3-4b5a84be39ad',
      '658327ea-f89d-4fab-a63d-7e88639e58f6',
    ],
    [
      'b689b0a8-53d0-40ab-baf2-68738e2966ac',
      '216adef6-5c7f-47e4-b989-5492eafa07d3',
    ],
    ['min_ttl     = 0', 'min_ttl     = 1'],
    ['force_destroy = false', 'force_destroy = true'],
    ['aws_api_gateway_rest_api.catalogue.id', 'aws_api_gateway_stage.pilot.id'],
    ['retain_on_delete    = false', 'retain_on_delete    = true'],
  ]) {
    assert(
      files['frontend.tf'].includes(from),
      'Fixture mutation must match actual source',
    );
    assert.throws(() =>
      assertAwsConfig({
        ...files,
        'frontend.tf': files['frontend.tf'].replace(from, to),
      }),
    );
  }
});
