// Bounded private plan/package/ownership records. Source and caches are never stored.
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
import { sha256 } from './frontend-safety.mjs';
import {
  lambdaPaths,
  safeMember,
  sessionId,
  workPath,
  stateKey,
  stateLockKey,
  stateIdentity,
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

export async function stateSnapshot(root, aws, target, settings) {
  const head = await aws([
    's3api',
    'head-object',
    '--bucket',
    settings.supportBucket,
    '--expected-bucket-owner',
    target.accountId,
    '--key',
    stateKey,
  ]);
  assert(
    typeof head.VersionId === 'string',
    'Versioned application state required',
  );
  const bytes = await getPrivate(
    aws,
    target,
    settings,
    root,
    stateKey,
    head.VersionId,
  );
  const identity = stateIdentity(
    JSON.parse(bytes.toString()),
    settings.lineage,
  );
  return {
    lineage: identity.lineage,
    serial: identity.serial,
    object: { version: head.VersionId, sha256: sha256(bytes) },
  };
}

// Only operational files are retained. Source is always checked out by Git revision.
export const recordFileAllowed = (name) =>
  /^(?:(?:apply|destroy)\.tfplan(?:\.json)?|plan-consumed-[a-f0-9]{64}\.json|removal\.json|frontend-cleanup\.journal\.json|frontend-[a-f0-9]{64}\.(?:json(?:\.journal\.json)?|invalidation\.json))$/.test(
    name,
  );
export const retainedFileAllowed = (name) =>
  lambdaPaths.includes(name) ||
  name === '.local/aws/deployment-review.json' ||
  (name.startsWith(workPath + '/') &&
    recordFileAllowed(name.slice(workPath.length + 1)));

export async function persistSession(root, aws) {
  let record;
  try {
    record = JSON.parse(
      await readFile(path.join(root, '.local/aws-session/active.json'), 'utf8'),
    );
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  const id = sessionId(record.id);
  const names = [...lambdaPaths];
  try {
    await lstat(path.join(root, '.local/aws/deployment-review.json'));
    names.push('.local/aws/deployment-review.json');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await mkdir(path.join(root, workPath), { recursive: true });
  names.push(
    ...(await readdir(path.join(root, workPath)))
      .filter(recordFileAllowed)
      .map((n) => workPath + '/' + n),
  );
  const files = [];
  for (const name of names) {
    assert(retainedFileAllowed(name));
    const bytes = await readFile(path.join(root, name));
    const hash = sha256(bytes);
    const prior = record.files?.find(
      (f) => f.path === name && f.sha256 === hash,
    );
    const key = prior?.key ?? `sessions/${id}/files/${hash}.bin`;
    if (!prior)
      await putPrivate(aws, record.target, record.settings, root, key, bytes);
    files.push({ path: name, bytes: bytes.length, sha256: hash, key });
  }
  record.files = files;
  const bytes = Buffer.from(JSON.stringify(record, null, 2) + '\n');
  await writeInside(root, '.local/aws-session/active.json', bytes);
  await putPrivate(
    aws,
    record.target,
    record.settings,
    root,
    `sessions/${id}/record.json`,
    bytes,
  );
  return record;
}

export function validateRecord(record, id, target, settings) {
  assert.equal(
    record.version,
    2,
    'Historical checkpoints are archival; use the Phase 8E lifecycle',
  );
  assert.equal(record.id, sessionId(id));
  assert.deepEqual(record.target, target, 'Private record target changed');
  assert.deepEqual(
    record.settings,
    settings,
    'Private record backend/repository changed',
  );
  assert(
    /^[a-f0-9]{40}$/.test(record.revision),
    'Invalid recorded Git revision',
  );
  assert(
    Array.isArray(record.files) && record.files.length <= 1000,
    'Invalid retained file inventory',
  );
  const seen = new Set();
  let total = 0;
  for (const row of record.files) {
    assert(
      retainedFileAllowed(row.path) && !seen.has(row.path),
      'Unexpected/duplicate retained path',
    );
    seen.add(row.path);
    assert(
      /^[a-f0-9]{64}$/.test(row.sha256) &&
        new RegExp(
          `^sessions/run-[1-9]\\d{0,19}-[1-9]\\d{0,3}/files/${row.sha256}\\.bin$`,
        ).test(row.key),
      'Invalid retained object',
    );
    total += row.bytes;
    assert(
      Number.isSafeInteger(row.bytes) &&
        row.bytes > 0 &&
        total <= 100 * 1024 * 1024,
      'Retained file size exceeds bound',
    );
  }
  assert(
    lambdaPaths.every((p) => seen.has(p)),
    'Missing deployment packages',
  );
  return record;
}

export async function loadRecord(root, id, target, settings, aws) {
  const bytes = await getPrivate(
    aws,
    target,
    settings,
    root,
    `sessions/${sessionId(id)}/record.json`,
  );
  return validateRecord(JSON.parse(bytes.toString()), id, target, settings);
}

export async function restoreFiles(root, record, aws) {
  for (const row of record.files) {
    const bytes = await getPrivate(
      aws,
      record.target,
      record.settings,
      root,
      row.key,
    );
    assert(
      bytes.length === row.bytes && sha256(bytes) === row.sha256,
      'Retained plan/package changed',
    );
    try {
      assert(
        (await readFile(path.join(root, row.path))).equals(bytes),
        'Use a fresh checkout; retained path already differs',
      );
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await writeInside(root, row.path, bytes);
  }
}
