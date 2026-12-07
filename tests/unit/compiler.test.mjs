import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import path from 'node:path';
import ts from 'typescript';

test('each backend compiler resolves installed Node 24 declarations while root tooling retains Node 26', async () => {
  for (const service of [
    'catalogue',
    'reservation',
    'ticketing',
    'attendee-registration',
  ]) {
    const dir = path.resolve(
      service === 'attendee-registration' ? 'support' : 'services',
      service,
    );
    const config = ts.readConfigFile(
      path.join(dir, 'tsconfig.json'),
      ts.sys.readFile,
    );
    const parsed = ts.parseJsonConfigFileContent(
      config.config,
      ts.sys,
      dir,
      undefined,
      path.join(dir, 'tsconfig.json'),
    );
    const resolved = ts.resolveTypeReferenceDirective(
      'node',
      path.join(dir, 'src/handler.ts'),
      parsed.options,
      ts.sys,
    ).resolvedTypeReferenceDirective;
    assert(resolved, `${service} Node declarations not resolved`);
    const manifest = JSON.parse(
      await readFile(
        path.join(path.dirname(resolved.resolvedFileName), 'package.json'),
        'utf8',
      ),
    );
    assert.equal(
      manifest.version.split('.')[0],
      '24',
      `${service} resolved wrong Node APIs`,
    );
  }
  const root = JSON.parse(
    await readFile('node_modules/@types/node/package.json', 'utf8'),
  );
  assert.equal(root.version.split('.')[0], '26');
});
