import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import configuration from '../../apps/web/vite.config.ts';

test('frontend preview has no API proxy; AWS development only accepts the regional HTTPS Gateway', async () => {
  const original = process.cwd();
  await mkdir(path.join(original, '.local/verification'), { recursive: true });
  const temporary = await mkdtemp(
    path.join(original, '.local/verification/web-dev-'),
  );
  const names = Object.keys(process.env).filter(
    (key) => key.startsWith('VITE_') || key.startsWith('EVENTSPHERE_'),
  );
  const saved = Object.fromEntries(names.map((key) => [key, process.env[key]]));
  const reset = () => {
    for (const key of Object.keys(process.env))
      if (key.startsWith('VITE_') || key.startsWith('EVENTSPHERE_'))
        delete process.env[key];
  };
  try {
    process.chdir(temporary);
    reset();
    const config = () =>
      configuration({ command: 'serve', mode: 'development' });
    assert.equal(config().server.proxy, undefined);
    process.env.VITE_DEPLOYMENT_ENV = 'preview';
    assert.equal(config().server.proxy, undefined);
    process.env.VITE_DEPLOYMENT_ENV = 'local';
    assert.throws(config, /Unsupported/);
    process.env.VITE_DEPLOYMENT_ENV = 'aws';
    assert.throws(config, /aws:infra -- web/);
    process.env.VITE_AWS_REGION = 'eu-west-1';
    for (const bad of [
      'http://127.0.0.1:4566',
      'https://foreign.example/pilot',
      'https://unit.execute-api.eu-west-2.amazonaws.com/pilot',
      'https://unit.execute-api.eu-west-1.amazonaws.com/other',
      'https://unit.execute-api.eu-west-1.amazonaws.com/pilot?token=private',
    ]) {
      process.env.EVENTSPHERE_AWS_GATEWAY_TARGET = bad;
      assert.throws(config, /validated regional Gateway/);
    }
    const target = 'https://unit.execute-api.eu-west-1.amazonaws.com/pilot';
    process.env.EVENTSPHERE_AWS_GATEWAY_TARGET = target;
    assert.deepEqual(Object.keys(config().server.proxy), [
      '/api/v1/catalogue',
      '/api/v1/reservation',
      '/api/v1/ticketing',
    ]);
    assert(
      Object.values(config().server.proxy).every(
        (proxy) => proxy.target === target,
      ),
    );
  } finally {
    process.chdir(original);
    reset();
    Object.assign(process.env, saved);
    await rm(temporary, { recursive: true, force: true });
  }
});
