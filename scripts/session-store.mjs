// Private, bounded continuity storage. No credentials, tfvars or Terraform cache enter bundles.
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  mkdir,
  readFile,
  readdir,
  realpath,
  lstat,
  writeFile,
} from 'node:fs/promises';
import { zipSync } from 'fflate';
import { sourcePathAllowed } from './source-policy.mjs';
import { sha256, digest, validateAssets } from './frontend-safety.mjs';
import {
  lambdaPaths,
  safeMember,
  safeUnzip,
  sessionId,
  workPath,
  stateKey,
  stateLockKey,
} from './session-safety.mjs';

export async function writeInside(root, member, bytes) {
  assert(safeMember(member), 'Unsafe output path');
  const base = await realpath(root);
  let directory = base;
  for (const part of member.split('/').slice(0, -1)) {
    directory = path.join(directory, part);
    await mkdir(directory, { recursive: true });
    assert(
      (await realpath(directory)) === directory,
      'Output directory redirected',
    );
  }
  const file = path.join(base, member);
  try {
    assert(!(await lstat(file)).isSymbolicLink(), 'Output file redirected');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await writeFile(file, bytes, { mode: 0o600 });
}
export const recordFileAllowed = (name) =>
  /^(?:(?:apply|destroy)\.tfplan(?:\.json)?|plan-consumed-[a-f0-9]{64}\.json|removal\.json|frontend-cleanup\.journal\.json|frontend-[a-f0-9]{64}\.(?:json(?:\.journal\.json)?|invalidation\.json))$/.test(
    name,
  );
export function bundleMemberAllowed(member) {
  if (member === 'record.json' || member === 'index.json') return true;
  if (member.startsWith('source/')) {
    const source = member.slice(7);
    return sourcePathAllowed(source) || lambdaPaths.includes(source);
  }
  if (member === 'runtime/deployment-review.json') return true;
  if (member.startsWith('runtime/work/'))
    return recordFileAllowed(member.slice(13));
  return (
    member.startsWith('runtime/frontend/') &&
    /^(?:index\.html|assets\/[A-Za-z0-9_.-]+\.(?:js|css|svg))$/.test(
      member.slice(17),
    )
  );
}
async function optional(file) {
  try {
    return await readFile(file);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
export async function bundleSession(root, record) {
  sessionId(record.id);
  const files = Object.create(null);
  async function collect(relative = '') {
    for (const entry of await readdir(path.join(root, relative), {
      withFileTypes: true,
    })) {
      const member = relative ? `${relative}/${entry.name}` : entry.name;
      assert(
        !entry.isSymbolicLink() || !sourcePathAllowed(member),
        'Source link outside frozen revision',
      );
      if (entry.isDirectory() && sourcePathAllowed(member, true))
        await collect(member);
      else if (entry.isFile() && sourcePathAllowed(member))
        files['source/' + member] = new Uint8Array(
          await readFile(path.join(root, member)),
        );
    }
  }
  await collect();
  for (const member of lambdaPaths)
    files['source/' + member] = new Uint8Array(
      await readFile(path.join(root, member)),
    );
  const marker = await optional(
    path.join(root, '.local/aws/deployment-review.json'),
  );
  if (marker) files['runtime/deployment-review.json'] = marker;
  const directory = path.join(root, workPath);
  await mkdir(directory, { recursive: true });
  for (const name of await readdir(directory))
    if (recordFileAllowed(name))
      files['runtime/work/' + name] = new Uint8Array(
        await readFile(path.join(directory, name)),
      );
  const manifests = Object.entries(files).filter(([name]) =>
    /^runtime\/work\/frontend-[a-f0-9]{64}\.json$/.test(name),
  );
  // The current immutable build is retained before the first upload and on every journal save.
  for (const [, bytes] of manifests) {
    const manifest = JSON.parse(Buffer.from(bytes).toString());
    validateAssets(manifest.files);
    for (const row of manifest.files) {
      const built = await optional(path.join(root, 'apps/web/dist', row.key));
      if (built && sha256(built) === row.sha256)
        files['runtime/frontend/' + row.key] = built;
    }
  }
  files['record.json'] = Buffer.from(JSON.stringify(record));
  files['index.json'] = Buffer.from(
    JSON.stringify(
      Object.fromEntries(
        Object.entries(files).map(([name, bytes]) => [
          name,
          { bytes: bytes.length, sha256: sha256(bytes) },
        ]),
      ),
    ),
  );
  for (const name of Object.keys(files))
    assert(bundleMemberAllowed(name), 'Unexpected private bundle member');
  return zipSync(files, { level: 6 });
}
export function inspectBundle(bytes, expected, target, settings) {
  assert.equal(sha256(bytes), expected, 'Private bundle checksum mismatch');
  const files = safeUnzip(bytes, bundleMemberAllowed);
  const index = JSON.parse(Buffer.from(files['index.json']).toString());
  assert.deepEqual(
    Object.keys(index).sort(),
    Object.keys(files)
      .filter((k) => k !== 'index.json')
      .sort(),
    'Incomplete bundle index',
  );
  for (const [name, row] of Object.entries(index))
    assert(
      row.bytes === files[name].length && row.sha256 === sha256(files[name]),
      'Private bundle member changed',
    );
  const record = JSON.parse(Buffer.from(files['record.json']).toString());
  sessionId(record.id);
  assert.deepEqual(
    record.target,
    target,
    'Private session has a foreign target',
  );
  assert.deepEqual(
    record.settings,
    settings,
    'Private session has a foreign backend/repository',
  );
  for (const name of [
    '.github/workflows/aws-session.yml',
    'scripts/aws-session.mjs',
    'scripts/session-safety.mjs',
    ...lambdaPaths,
  ])
    assert(files['source/' + name], 'Session source/packages incomplete');
  return { files, record };
}
export async function restoreBundle(root, inspected) {
  await mkdir(root, { recursive: false });
  for (const [name, bytes] of Object.entries(inspected.files)) {
    let destination;
    if (name.startsWith('source/')) destination = name.slice(7);
    else if (name === 'runtime/deployment-review.json')
      destination = '.local/aws/deployment-review.json';
    else if (name.startsWith('runtime/work/'))
      destination = workPath + '/' + name.slice(13);
    else if (name.startsWith('runtime/frontend/'))
      destination = 'apps/web/dist/' + name.slice(17);
    if (destination) await writeInside(root, destination, bytes);
  }
  await writeInside(
    root,
    '.local/aws/target.json',
    JSON.stringify(inspected.record.target),
  );
  await writeInside(
    root,
    '.local/aws/session.json',
    JSON.stringify(inspected.record.settings),
  );
  await writeInside(
    root,
    '.local/aws-session/active.json',
    JSON.stringify(inspected.record),
  );
}
export async function putPrivate(
  aws,
  target,
  settings,
  root,
  key,
  bytes,
  extra = [],
) {
  assert(
    safeMember(key) && key.startsWith('sessions/'),
    'Private record key outside session prefix',
  );
  const file = path.join(root, '.local/aws-session/transfer');
  await writeInside(root, '.local/aws-session/transfer', bytes);
  return aws([
    's3api',
    'put-object',
    '--bucket',
    settings.supportBucket,
    '--expected-bucket-owner',
    target.accountId,
    '--key',
    key,
    '--body',
    file,
    '--server-side-encryption',
    'AES256',
    '--checksum-algorithm',
    'SHA256',
    '--checksum-sha256',
    Buffer.from(sha256(bytes), 'hex').toString('base64'),
    ...extra,
  ]);
}
export async function getPrivate(aws, target, settings, root, key, version) {
  assert(
    safeMember(key) &&
      (key.startsWith('sessions/') ||
        key === stateKey ||
        (key === stateLockKey &&
          typeof version === 'string' &&
          /^[A-Za-z0-9._+-]{1,1024}$/.test(version))),
    'Private read outside approved prefixes',
  );
  const file = path.join(root, '.local/aws-session/download');
  await writeInside(root, '.local/aws-session/download', '');
  const result = await aws([
    's3api',
    'get-object',
    '--bucket',
    settings.supportBucket,
    '--expected-bucket-owner',
    target.accountId,
    '--key',
    key,
    '--checksum-mode',
    'ENABLED',
    ...(version ? ['--version-id', version] : []),
    file,
  ]);
  const bytes = await readFile(file);
  assert(
    result.ServerSideEncryption === 'AES256',
    'Private storage encryption mismatch',
  );
  if (result.ChecksumSHA256)
    assert(
      result.ChecksumSHA256 ===
        Buffer.from(sha256(bytes), 'hex').toString('base64'),
      'Storage checksum mismatch',
    );
  return bytes;
}
export async function checkpointSession(root, aws) {
  const active = await optional(
    path.join(root, '.local/aws-session/active.json'),
  );
  if (!active) return;
  const record = JSON.parse(active.toString());
  const bytes = await bundleSession(root, record),
    hash = sha256(bytes);
  await putPrivate(
    aws,
    record.target,
    record.settings,
    root,
    `sessions/${sessionId(record.id)}/checkpoints/${hash}.zip`,
    bytes,
  );
  await putPrivate(
    aws,
    record.target,
    record.settings,
    root,
    `sessions/${record.id}/latest.json`,
    Buffer.from(
      JSON.stringify({
        id: record.id,
        sha256: hash,
        recordSha256: digest(record),
      }),
    ),
  );
}
