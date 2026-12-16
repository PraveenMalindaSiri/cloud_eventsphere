import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  validateWorkingState,
  operatorConfiguration,
} from '../../scripts/local-safety.mjs';
import {
  localContext,
  runtimeInventory,
  publishAssets,
} from '../../scripts/local-operations.mjs';
import { assetManifest } from '../../scripts/frontend-safety.mjs';

const target = {
  accountId: '123456789012',
  region: 'ap-south-1',
  prefix: 'eventsphere-unit-pilot',
  personalAccountConfirmed: true,
  reservedConcurrency: -1,
};
const origin = { lineage: 'unit-original-lineage', minimumSerial: 1121 };
const empty = () => ({
  version: 4,
  lineage: origin.lineage,
  serial: 1121,
  resources: [],
  outputs: {},
});
async function temporary(t) {
  const parent = path.resolve('.local/verification');
  await mkdir(parent, { recursive: true });
  const root = await mkdtemp(path.join(parent, 'operator with spaces-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
test('working state rejects rollback, foreign lineage, resource identities and stale remote backend metadata', async (t) => {
  validateWorkingState(empty(), origin, target);
  for (const change of [
    { serial: 1103 },
    { lineage: 'foreign' },
    {
      resources: [{ mode: 'managed', type: 'aws_iam_role', name: 'delivery' }],
    },
  ])
    assert.throws(() =>
      validateWorkingState({ ...empty(), ...change }, origin, target),
    );
  const root = await temporary(t);
  const application = path.join(root, '.local/aws/application');
  await mkdir(application, { recursive: true });
  for (const [file, value] of [
    ['target.json', target],
    ['application/origin.json', origin],
    ['application/terraform.tfstate', empty()],
  ])
    await writeFile(path.join(root, '.local/aws', file), JSON.stringify(value));
  await writeFile(
    path.join(root, '.local/aws/config'),
    '[profile eventsphere-pilot]\nregion=ap-south-1\noutput=json\n',
  );
  await writeFile(
    path.join(root, '.local/aws/credentials'),
    '[eventsphere-pilot]\naws_access_key_id=UNIT_ONLY\naws_secret_access_key=UNIT_ONLY\n',
  );
  assert.equal((await operatorConfiguration(root)).state.serial, 1121);
  const secret = 'SECRET_PASSWORD_TOKEN_INPUT';
  const context = await localContext(root, async () => {
    throw Object.assign(new Error(secret), {
      stderr: `An error occurred (AccessDenied) when calling the GetBucketAcl operation: User private-identity is not authorized to perform: s3:GetBucketAcl because no identity-based policy allows the action. Password=${secret}`,
    });
  });
  await assert.rejects(
    context.aws(['s3api', 'get-bucket-acl', '--bucket', secret]),
    (error) => {
      assert.match(
        error.message,
        /AWS s3api get-bucket-acl failed \(AccessDenied\)/,
      );
      assert.match(error.message, /s3:GetBucketAcl/);
      assert.match(error.message, /no identity-based policy allows/);
      assert(!error.message.includes(secret));
      assert(!error.message.includes('private-identity'));
      return true;
    },
  );
  await mkdir(path.join(application, 'terraform-data'));
  await writeFile(
    path.join(application, 'terraform-data/terraform.tfstate'),
    JSON.stringify({ backend: { type: 's3', config: {} } }),
  );
  await assert.rejects(
    operatorConfiguration(root),
    /Unexpected initialized backend/,
  );
});
test('runtime inventory uses exact state-owned bucket and refuses foreign tags, versioning and unexpected keys before cleanup', async () => {
  const bucket = `${target.prefix}-${target.accountId}-${target.region}-web`;
  const state = {
    resources: [
      {
        type: 'aws_s3_bucket',
        name: 'frontend',
        instances: [{ attributes: { id: bucket } }],
      },
    ],
  };
  let version,
    key = 'index.html',
    tag = target.prefix;
  const calls = [];
  const aws = async (args) => {
    calls.push(args);
    assert(!args[1].startsWith('delete'));
    assert(args.includes(bucket));
    assert(args.includes(target.accountId));
    return {
      'head-bucket': {},
      'get-bucket-tagging': { TagSet: [{ Key: 'Project', Value: tag }] },
      'get-bucket-versioning': { Status: version },
      'list-objects-v2': {
        Contents: [{ Key: key, ETag: 'unit-etag', Size: 4 }],
      },
    }[args[1]];
  };
  assert.equal((await runtimeInventory(state, target, aws)).objects.length, 1);
  version = 'Enabled';
  await assert.rejects(runtimeInventory(state, target, aws), /Versioned/);
  version = undefined;
  tag = 'foreign';
  await assert.rejects(runtimeInventory(state, target, aws), /ownership/);
  tag = target.prefix;
  key = 'private.tfstate';
  await assert.rejects(runtimeInventory(state, target, aws));
  assert(calls.length > 0);
});
test('extra schedules require the exact owned group, execution role and publisher target', async () => {
  const group = target.prefix + '-issuance';
  const arn = `arn:aws:lambda:${target.region}:${target.accountId}:function:${target.prefix}-reservation-publisher`;
  const role = `arn:aws:iam::${target.accountId}:role/${target.prefix}-scheduler`;
  const state = {
    resources: [
      {
        type: 'aws_scheduler_schedule_group',
        name: 'issuance',
        instances: [{ attributes: { name: group, arn: 'unit-group-arn' } }],
      },
      {
        type: 'aws_lambda_function',
        name: 'publisher',
        instances: [{ attributes: { arn } }],
      },
      {
        type: 'aws_iam_role',
        name: 'scheduler',
        instances: [{ attributes: { arn: role } }],
      },
    ],
  };
  let actualRole = role;
  const aws = async (args) => {
    if (args[1] === 'get-schedule-group') return {};
    if (args[1] === 'list-tags-for-resource')
      return { Tags: [{ Key: 'Project', Value: target.prefix }] };
    if (args[1] === 'list-schedules')
      return { Schedules: [{ Name: target.prefix + '-extra' }] };
    assert.equal(args[1], 'get-schedule');
    return {
      Name: target.prefix + '-extra',
      GroupName: group,
      Target: { Arn: arn, RoleArn: actualRole },
    };
  };
  assert.equal(
    (await runtimeInventory(state, target, aws)).schedules.length,
    1,
  );
  actualRole = 'foreign-role';
  await assert.rejects(runtimeInventory(state, target, aws), /schedule role/);
});
test('publication verifies every uploaded checksum and stops before the shell when an asset verification fails', async (t) => {
  const root = await temporary(t),
    dist = path.join(root, 'apps/web/dist');
  await mkdir(path.join(dist, 'assets'), { recursive: true });
  await writeFile(path.join(dist, 'index.html'), '<html>unit</html>');
  await writeFile(path.join(dist, 'assets/app-unit1234.js'), 'unit');
  const files = await assetManifest(dist),
    puts = [];
  let last,
    corrupt = false;
  const aws = async (args) => {
    const key = args[args.indexOf('--key') + 1];
    assert(args.includes('--expected-bucket-owner'));
    if (args[1] === 'put-object') {
      puts.push(key);
      last = args;
      return {};
    }
    const row = files.find((f) => f.key === key);
    return {
      ChecksumSHA256: corrupt
        ? 'wrong'
        : last[last.indexOf('--checksum-sha256') + 1],
      ContentLength: row.size,
      ContentType: row.contentType,
      CacheControl: row.cacheControl,
    };
  };
  await publishAssets(root, { frontend_bucket: 'unit' }, target, aws, files);
  assert.equal(puts.at(-1), 'index.html');
  puts.length = 0;
  corrupt = true;
  await assert.rejects(
    publishAssets(root, { frontend_bucket: 'unit' }, target, aws, files),
    /checksum/,
  );
  assert.deepEqual(puts, ['assets/app-unit1234.js']);
});
test(
  'PowerShell 5.1 entrypoints parse and native failures stop execution with paths containing spaces',
  { skip: process.platform !== 'win32' },
  async () => {
    const { stdout } = await promisify(execFile)(
      'powershell',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        path.resolve('tests/unit/operator-native.ps1'),
      ],
      { windowsHide: true },
    );
    assert.match(stdout, /PASS native failures, paths and PowerShell parsing/);
  },
);
