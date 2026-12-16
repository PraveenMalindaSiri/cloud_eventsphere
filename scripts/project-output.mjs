import assert from 'node:assert/strict';
import { mkdir, lstat, realpath } from 'node:fs/promises';
import path from 'node:path';

export async function projectOutput(root, relative) {
  assert(
    typeof relative === 'string' &&
      /^(?:docs\/phases\/phase-\d+[A-Za-z0-9_./-]*|\.local\/exports|\.local\/verification\/terraform|\.local\/aws-session\/work)$/.test(
        relative,
      ) &&
      relative.split('/').every((s) => s && s !== '.' && s !== '..'),
    'Use a validated project-relative phase output directory',
  );
  const base = await realpath(root);
  let current = base;
  for (const part of relative.split('/')) {
    current = path.join(current, part);
    try {
      assert(
        !(await lstat(current)).isSymbolicLink(),
        'Output links forbidden',
      );
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await mkdir(current);
    }
    assert.equal(await realpath(current), current, 'Output path redirected');
  }
  return current;
}

export function outputArguments(args, defaultDirectory) {
  if (!args.length) return defaultDirectory;
  assert(
    args.length === 2 && args[0] === '--output-dir',
    'Use --output-dir relative/path',
  );
  return args[1];
}
