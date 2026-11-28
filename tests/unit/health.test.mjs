import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchHealth } from '../../apps/web/src/health.ts';
import { config } from '../../apps/web/src/config.ts';

const healthy = { service: 'catalogue', status: 'ok', version: '0.1.0' };
const check = (signal = new AbortController().signal) =>
  fetchHealth('catalogue', signal);

test('healthy services display their own version independently of the frontend', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ ...healthy, version: '2.4.1-rc.2' }),
  );
  assert.deepEqual(await check(), {
    state: 'available',
    detail: 'Liveness confirmed · v2.4.1-rc.2',
  });
});

test('malformed JSON is an invalid response without exposing its body', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('private invalid body'),
  );
  assert.deepEqual(await check(), {
    state: 'error',
    detail: 'Invalid JSON response',
  });
});

test('wrong identity, status, shape and empty or unsafe versions are unexpected responses', async (t) => {
  for (const body of [
    null,
    [],
    'ok',
    {},
    { ...healthy, service: 'ticketing' },
    { ...healthy, status: 'down' },
    { ...healthy, version: '' },
    { ...healthy, version: 1 },
    { ...healthy, version: '  ' },
    { ...healthy, version: '<unsafe>' },
    { ...healthy, version: 'x'.repeat(65) },
  ]) {
    const mock = t.mock.method(globalThis, 'fetch', async () =>
      Response.json(body),
    );
    assert.deepEqual(await check(), {
      state: 'error',
      detail: 'Unexpected health response',
    });
    mock.mock.restore();
  }
});

test('HTTP failures show only a safe status without parsing the body', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('private body', { status: 503 }),
  );
  assert.deepEqual(await check(), { state: 'error', detail: 'HTTP 503' });
});

test('network failure is distinct from invalid responses and timeouts', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('private network detail');
  });
  assert.deepEqual(await check(), {
    state: 'unavailable',
    detail: 'Could not reach the service',
  });
});

function waitForAbort(_url, { signal }) {
  return new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), {
      once: true,
    });
  });
}

test('a bounded request reports timeout separately from connectivity', async (t) => {
  const original = config.healthTimeoutMs;
  config.healthTimeoutMs = 20;
  // AbortSignal.timeout alone does not keep Node's event loop alive.
  const keepAlive = setInterval(() => {}, 1000);
  t.after(() => {
    config.healthTimeoutMs = original;
    clearInterval(keepAlive);
  });
  t.mock.method(globalThis, 'fetch', waitForAbort);
  assert.deepEqual(await check(), {
    state: 'unavailable',
    detail: 'Timed out after 0.02 seconds',
  });
});

test('timeout while reading a response body remains a timeout', async (t) => {
  const original = config.healthTimeoutMs;
  config.healthTimeoutMs = 20;
  const keepAlive = setInterval(() => {}, 1000);
  t.after(() => {
    config.healthTimeoutMs = original;
    clearInterval(keepAlive);
  });
  t.mock.method(globalThis, 'fetch', async (url, options) => ({
    ok: true,
    json: () => waitForAbort(url, options),
  }));
  assert.equal((await check()).detail, 'Timed out after 0.02 seconds');
});

test('cancelling stale work aborts the fetch without reporting a network failure', async (t) => {
  const controller = new AbortController();
  t.mock.method(globalThis, 'fetch', waitForAbort);
  const pending = check(controller.signal);
  controller.abort();
  assert.equal((await pending).detail, 'Check cancelled');
});

test('already cancelled work never starts another fetch', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () =>
    Response.json(healthy),
  );
  assert.equal((await check(AbortSignal.abort())).detail, 'Check cancelled');
  assert.equal(mock.mock.callCount(), 0);
});
