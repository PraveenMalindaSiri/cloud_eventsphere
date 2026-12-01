import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchHealth } from '../../apps/web/src/health.ts';
import { config, services } from '../../apps/web/src/config.ts';

const healthy = { service: 'catalogue', status: 'ok', version: '0.1.0' };
const check = (signal = new AbortController().signal) =>
  fetchHealth('catalogue', signal);

test('Catalogue-only diagnostics request Catalogue and explicitly disable other services', async (t) => {
  const original = config.catalogueOnlyHealth;
  config.catalogueOnlyHealth = true;
  t.after(() => (config.catalogueOnlyHealth = original));
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    requests.push(url);
    return Response.json(healthy);
  });
  const results = await Promise.all(
    services.map(({ id }) => fetchHealth(id, new AbortController().signal)),
  );
  assert.deepEqual(requests, ['/api/v1/catalogue/health']);
  assert.equal(results[0].state, 'available');
  assert.deepEqual(results.slice(1), [
    { state: 'disabled', detail: 'Not checked in this diagnostics mode.' },
    { state: 'disabled', detail: 'Not checked in this diagnostics mode.' },
  ]);
});

test('Catalogue-only diagnostics still report genuine enabled-service failures', async (t) => {
  const original = config.catalogueOnlyHealth;
  config.catalogueOnlyHealth = true;
  t.after(() => (config.catalogueOnlyHealth = original));
  const mock = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('private failure', { status: 503 }),
  );
  assert.deepEqual(await check(), { state: 'error', detail: 'HTTP 503' });
  mock.mock.restore();
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('private connection detail');
  });
  assert.deepEqual(await check(), {
    state: 'unavailable',
    detail: 'Could not reach the service',
  });
});

test('default native diagnostics request all three services and preserve their failures', async (t) => {
  assert.equal(config.catalogueOnlyHealth, false);
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    requests.push(url);
    if (url.includes('/reservation/'))
      return new Response('private failure', { status: 503 });
    if (url.includes('/ticketing/'))
      throw new TypeError('private connection detail');
    return Response.json(healthy);
  });
  const results = await Promise.all(
    services.map(({ id }) => fetchHealth(id, new AbortController().signal)),
  );
  assert.deepEqual(
    requests,
    services.map(({ id }) => `/api/v1/${id}/health`),
  );
  assert.equal(results[0].state, 'available');
  assert.deepEqual(results[1], { state: 'error', detail: 'HTTP 503' });
  assert.deepEqual(results[2], {
    state: 'unavailable',
    detail: 'Could not reach the service',
  });
});

test('healthy services display their own version independently of the frontend', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ ...healthy, version: '2.4.1-rc.2' }),
  );
  assert.deepEqual(await check(), {
    state: 'available',
    detail: 'Liveness confirmed · v2.4.1-rc.2',
  });
});

test('two-service gateway mode enables Reservation while Ticketing stays disabled', async (t) => {
  const original = {
    catalogue: config.catalogueOnlyHealth,
    reservation: config.reservationHealth,
  };
  config.catalogueOnlyHealth = true;
  config.reservationHealth = true;
  t.after(() => {
    config.catalogueOnlyHealth = original.catalogue;
    config.reservationHealth = original.reservation;
  });
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    requests.push(url);
    return Response.json({
      service: url.includes('/catalogue/') ? 'catalogue' : 'reservation',
      status: 'ok',
      version: '0.1.0',
    });
  });
  const result = await Promise.all(
    services.map(({ id }) => fetchHealth(id, new AbortController().signal)),
  );
  assert.deepEqual(requests, [
    '/api/v1/catalogue/health',
    '/api/v1/reservation/health',
  ]);
  assert.deepEqual(
    result.map((row) => row.state),
    ['available', 'available', 'disabled'],
  );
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
