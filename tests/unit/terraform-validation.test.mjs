import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:net';
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { withProviderTemporaryDirectory } from '../../scripts/check-terraform.mjs';

test('Linux provider temporaries stay short and project-local, and only this invocation is cleaned on success/failure', async () => {
  const root = await realpath(process.cwd());
  const parent = path.join(root, '.local');
  const evidence = path.join(parent, 'verification/terraform');
  await mkdir(evidence, { recursive: true });
  const scratch = await mkdtemp(path.join(evidence, 'temp-test-'));
  // Another invocation's directory must survive either cleanup path.
  const sibling = await mkdtemp(path.join(parent, 'tf-'));
  await writeFile(path.join(sibling, 'sentinel'), 'preserve');
  try {
    for (const fail of [false, true]) {
      let temporary;
      const failure = new Error('synthetic validation failure');
      const invoke = () =>
        withProviderTemporaryDirectory(
          root,
          scratch,
          async (env) => {
            temporary = env.TMPDIR;
            assert.deepEqual(env, {
              TMP: temporary,
              TEMP: temporary,
              TMPDIR: temporary,
            });
            assert.equal(path.dirname(temporary), parent);
            assert.match(path.basename(temporary), /^tf-[A-Za-z0-9]{6}$/);
            assert.notEqual(temporary, sibling);
            const socket = path.join(temporary, 'plugin1234567890');
            if (process.platform === 'linux') {
              const server = createServer();
              await new Promise((resolve, reject) => {
                server.once('error', reject);
                server.listen(socket, resolve);
              });
              await new Promise((resolve, reject) =>
                server.close((error) => (error ? reject(error) : resolve())),
              );
            } else await writeFile(socket, 'synthetic provider temporary');

            const checkout =
              '/home/runner/work/cloud_eventsphere/cloud_eventsphere';
            const oldSocket = path.posix.join(
              checkout,
              '.local/verification/terraform/validation-AIAykX/plugin1234567890',
            );
            const newSocket = path.posix.join(
              checkout,
              '.local',
              path.basename(temporary),
              'plugin1234567890',
            );
            assert(
              Buffer.byteLength(oldSocket) >= 108,
              'Fixture must expose the former Linux socket-path risk',
            );
            assert(
              Buffer.byteLength(newSocket) < 108,
              'Normal GitHub checkout must leave Unix socket filename headroom',
            );
            if (fail) throw failure;
            return 'validated';
          },
          'linux',
        );
      if (fail) await assert.rejects(invoke(), (error) => error === failure);
      else assert.equal(await invoke(), 'validated');
      await assert.rejects(access(temporary), { code: 'ENOENT' });
      assert.equal(
        await readFile(path.join(sibling, 'sentinel'), 'utf8'),
        'preserve',
      );
      await access(scratch);
    }
    // Windows keeps its original scratch location and never deletes it.
    await withProviderTemporaryDirectory(
      root,
      scratch,
      async (env) => {
        assert.deepEqual(env, { TMP: scratch, TEMP: scratch, TMPDIR: scratch });
      },
      'win32',
    );
    await access(scratch);
  } finally {
    assert.equal(path.dirname(sibling), parent);
    assert.equal(path.dirname(scratch), evidence);
    await rm(sibling, { recursive: true, force: true });
    await rm(scratch, { recursive: true, force: true });
  }
});
