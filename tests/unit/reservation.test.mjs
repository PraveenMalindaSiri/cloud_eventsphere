import assert from 'node:assert/strict';
import { test } from 'node:test';
import https from 'node:https';
import { EventEmitter } from 'node:events';
import { createReservationService } from '../../services/reservation/src/domain.ts';
import {
  createStore,
  databaseConfig,
} from '../../services/reservation/src/store.ts';
import {
  createCatalogue,
  catalogueBase,
  parseCatalogueEvent,
} from '../../services/reservation/src/catalogue.ts';
import {
  initialCapacity,
  seedInventory,
} from '../../services/reservation/src/seed.ts';
import {
  reservationId,
  fingerprint,
  TransactionFailure,
  ReservationError,
  capacityRow,
} from '../../services/reservation/src/model.ts';
import { buildApp } from '../../services/reservation/src/app.ts';
const id = '10000000-0000-4000-8000-000000000001',
  now = '2026-12-01T00:00:00.000Z';
const principal = { subject: 'synthetic-attendee-a', role: 'attendee' };
const input = { eventId: id, quantity: 1, idempotencyKey: 'synthetic-key-001' };
const event = {
  eventId: id,
  title: 'Synthetic',
  description: 'Test only',
  venue: 'Test venue',
  startsAt: '2027-01-01T00:00:00.000Z',
};
const code = (value) => (error) =>
  error instanceof ReservationError && error.code === value;
function fixture() {
  const rows = new Map();
  let calls = 0;
  const inventory = initialCapacity(id, 3, now);
  const store = {
    async capacity() {
      return inventory;
    },
    async reservation(key) {
      return rows.get(key);
    },
    async confirm(row) {
      calls++;
      rows.set(row.reservationId, row);
      inventory.remainingCapacity -= row.quantity;
    },
  };
  const catalogue = {
    async get() {
      return event;
    },
  };
  return {
    rows,
    inventory,
    store,
    catalogue,
    get calls() {
      return calls;
    },
    service: createReservationService({
      store,
      catalogue,
      clock: () => new Date(now),
    }),
  };
}
test('attendee-scoped durable identity, sequential replay and conflicting reuse', async () => {
  const f = fixture();
  const first = await f.service.confirm(principal, input);
  f.catalogue.get = async () => {
    throw new Error('replay must not call Catalogue');
  };
  assert.deepEqual(await f.service.confirm(principal, input), first);
  assert.equal(f.calls, 1);
  await assert.rejects(
    f.service.confirm(principal, { ...input, quantity: 2 }),
    code('IDEMPOTENCY_CONFLICT'),
  );
  assert.notEqual(
    reservationId('other', input.idempotencyKey),
    first.reservationId,
  );
  assert.match(first.reservationId, /^res_[a-f0-9]{64}$/);
  assert.equal(first.fingerprint, fingerprint(id, 1));
  assert.deepEqual(await f.service.own(principal, first.reservationId), first);
  await assert.rejects(
    f.service.own({ ...principal, subject: 'other' }, first.reservationId),
    code('NOT_FOUND'),
  );
});
test('invalid requests and untrusted roles fail before any storage or dependency work', async () => {
  const f = fixture();
  f.store.reservation = async () => {
    throw new Error('must not read');
  };
  for (const p of [
    null,
    { ...principal, role: 'organiser' },
    { ...principal, subject: '' },
  ])
    await assert.rejects(f.service.confirm(p, input), code('FORBIDDEN'));
  for (const request of [
    null,
    { ...input, eventId: 'bad' },
    { ...input, quantity: 0 },
    { ...input, quantity: 11 },
    { ...input, quantity: 1.5 },
    { ...input, idempotencyKey: 'short' },
    { ...input, idempotencyKey: 'x'.repeat(129) },
  ])
    await assert.rejects(
      f.service.confirm(principal, request),
      code('BAD_REQUEST'),
    );
  assert.equal(f.calls, 0);
});
test('missing/draft and past Catalogue events cannot consume capacity', async () => {
  for (const value of [undefined, { ...event, startsAt: now }]) {
    const f = fixture();
    f.catalogue.get = async () => value;
    await assert.rejects(
      f.service.confirm(principal, input),
      code('NOT_FOUND'),
    );
    assert.equal(f.calls, 0);
  }
});
test('dependency and malformed event failures do not become missing or modify capacity', async () => {
  const f = fixture();
  f.catalogue.get = async () => ({ ...event, eventId: 'other' });
  await assert.rejects(
    f.service.confirm(principal, input),
    code('DEPENDENCY_UNAVAILABLE'),
  );
  assert.equal(f.calls, 0);
  f.catalogue.get = async () => {
    throw new ReservationError('DEPENDENCY_UNAVAILABLE');
  };
  await assert.rejects(
    f.service.confirm(principal, input),
    code('DEPENDENCY_UNAVAILABLE'),
  );
  assert.equal(f.inventory.remainingCapacity, 3);
});
test('transaction cancellation distinguishes exhausted capacity and missing configuration', async () => {
  const f = fixture();
  f.inventory.remainingCapacity = 0;
  f.store.confirm = async () => {
    throw new TransactionFailure(['ConditionalCheckFailed', 'None']);
  };
  await assert.rejects(
    f.service.confirm(principal, input),
    code('CAPACITY_EXHAUSTED'),
  );
  assert.equal(f.rows.size, 0);
  f.store.capacity = async () => undefined;
  await assert.rejects(
    f.service.confirm(principal, input),
    code('DEPENDENCY_UNAVAILABLE'),
  );
});
test('ambiguous committed response is reconciled; no compensation or second decrement', async () => {
  const f = fixture(),
    confirm = f.store.confirm;
  f.store.confirm = async (row) => {
    await confirm(row);
    throw new TransactionFailure();
  };
  const row = await f.service.confirm(principal, input);
  assert.equal(row.status, 'confirmed');
  assert.equal(f.calls, 1);
  assert.equal(f.inventory.remainingCapacity, 2);
});
test('transaction conflicts retry at most three times and require the same key after uncertainty', async () => {
  const f = fixture();
  let attempts = 0;
  f.store.confirm = async () => {
    attempts++;
    throw new TransactionFailure(['TransactionConflict', 'None']);
  };
  await assert.rejects(
    f.service.confirm(principal, input),
    code('DEPENDENCY_UNAVAILABLE'),
  );
  assert.equal(attempts, 3);
  assert.equal(f.inventory.remainingCapacity, 3);
});
test('store uses strong exact reads and one conditional transaction across both owned tables', async () => {
  const calls = [];
  const store = createStore(
    {
      async send(command, options) {
        calls.push({ command, options });
        return {};
      },
    },
    {
      capacityTable: 'fixture-capacity',
      reservationTable: 'fixture-reservations',
    },
  );
  const signal = new AbortController().signal;
  assert.equal(await store.capacity(id, signal), undefined);
  assert.equal(calls[0].command.input.ConsistentRead, true);
  const row = {
    reservationId: reservationId(principal.subject, input.idempotencyKey),
    attendeeSubject: principal.subject,
    eventId: id,
    quantity: 1,
    fingerprint: fingerprint(id, 1),
    status: 'confirmed',
    createdAt: now,
  };
  await store.confirm(row, signal);
  const transaction = calls[1].command;
  assert.equal(transaction.constructor.name, 'TransactWriteCommand');
  assert.equal(transaction.input.TransactItems.length, 2);
  assert.match(
    transaction.input.TransactItems[0].Update.ConditionExpression,
    /remainingCapacity >= :quantity/,
  );
  assert.equal(
    transaction.input.TransactItems[1].Put.ConditionExpression,
    'attribute_not_exists(reservationId)',
  );
  assert(
    calls.every((call) => call.options.abortSignal instanceof AbortSignal),
  );
});
test('runtime and Catalogue clients reject retired/unknown modes and untrusted endpoints', () => {
  for (const env of [
    {},
    { DEPLOYMENT_ENV: 'local' },
    { DEPLOYMENT_ENV: 'other' },
    { DEPLOYMENT_ENV: 'aws', RESERVATION_TABLE_NAME: 'other' },
  ])
    assert.throws(() => databaseConfig(env), code('DEPENDENCY_UNAVAILABLE'));
  for (const base of [
    'https://external.test',
    'http://127.0.0.1:4566/other',
    'http://localhost.localstack.cloud:4566/_aws/execute-api/api/local',
  ])
    assert.throws(
      () =>
        catalogueBase({
          DEPLOYMENT_ENV: 'aws',
          DEPLOYMENT_REGION: 'eu-west-1',
          CATALOGUE_GATEWAY_BASE_URL: base,
        }),
      code('DEPENDENCY_UNAVAILABLE'),
    );
  assert.throws(
    () => createCatalogue('http://external.test', 'eu-west-1'),
    code('DEPENDENCY_UNAVAILABLE'),
  );
});

test('Catalogue client validates DTO and refuses redirects, unavailable and malformed responses', async (t) => {
  const client = createCatalogue(
    'https://api123.execute-api.eu-west-1.amazonaws.com/pilot',
    'eu-west-1',
  );
  let status = 200,
    body = JSON.stringify({ event });
  const mock = t.mock.method(https, 'get', (_url, options, callback) => {
    assert(options.signal instanceof AbortSignal);
    const request = new EventEmitter();
    queueMicrotask(() => {
      const response = new EventEmitter();
      response.statusCode = status;
      response.destroy = () => {};
      callback(response);
      response.emit('data', Buffer.from(body));
      response.emit('end');
    });
    return request;
  });
  assert.deepEqual(await client.get(id, new AbortController().signal), event);
  status = 404;
  assert.equal(await client.get(id, new AbortController().signal), undefined);
  for (const failure of [301, 503]) {
    status = failure;
    await assert.rejects(
      client.get(id, new AbortController().signal),
      code('DEPENDENCY_UNAVAILABLE'),
    );
  }
  status = 200;
  body = 'private malformed';
  await assert.rejects(
    client.get(id, new AbortController().signal),
    code('DEPENDENCY_UNAVAILABLE'),
  );
  mock.mock.restore();
  assert.throws(
    () =>
      parseCatalogueEvent({ event: { ...event, organiserId: 'private' } }, id),
    code('DEPENDENCY_UNAVAILABLE'),
  );
});
test('Catalogue total timeout is bounded and classified as unavailable', async (t) => {
  t.mock.method(https, 'get', (_url, { signal }) => {
    const request = new EventEmitter();
    signal.addEventListener(
      'abort',
      () => request.emit('error', new Error('private timeout')),
      { once: true },
    );
    return request;
  });
  const keepAlive = setInterval(() => {}, 1000);
  try {
    await assert.rejects(
      createCatalogue(
        'https://api123.execute-api.eu-west-1.amazonaws.com/pilot',
        'eu-west-1',
      ).get(id, AbortSignal.timeout(20)),
      code('DEPENDENCY_UNAVAILABLE'),
    );
  } finally {
    clearInterval(keepAlive);
  }
});
test('public availability and protected routes fail closed, health is dependency-free and errors stay safe', async () => {
  const f = fixture();
  f.inventory.remainingCapacity = 0;
  const app = buildApp({ service: f.service });
  try {
    assert.equal(
      (await app.inject('/api/v1/reservation/health')).statusCode,
      200,
    );
    const result = await app.inject(
      `/api/v1/reservation/events/${id}/availability`,
    );
    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.json(), {
      eventId: id,
      totalCapacity: 3,
      remainingCapacity: 0,
    });
    assert.equal(result.headers['cache-control'], 'no-store');
    assert.equal(
      (await app.inject('/api/v1/reservation/events/bad/availability'))
        .statusCode,
      400,
    );
    f.catalogue.get = async () => undefined;
    assert.equal(
      (await app.inject(`/api/v1/reservation/events/${id}/availability`))
        .statusCode,
      404,
    );
    f.catalogue.get = async () => {
      throw new ReservationError('DEPENDENCY_UNAVAILABLE');
    };
    const failed = await app.inject(
      `/api/v1/reservation/events/${id}/availability`,
    );
    assert.equal(failed.statusCode, 503);
    assert(!failed.body.includes('TableName'));
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'])
      for (const url of [
        '/api/v1/reservation/reservations',
        `/api/v1/reservation/events/${id}/availability`,
      ])
        assert.equal(
          (await app.inject({ method, url, payload: { attendeeId: 'fake' } }))
            .statusCode,
          method === 'POST' && url === '/api/v1/reservation/reservations'
            ? 503
            : 404,
        );
    assert.equal(
      (await app.inject('/api/v1/reservation/reservations/res_any')).statusCode,
      503,
    );
  } finally {
    await app.close();
  }
  const bare = buildApp();
  try {
    assert.equal(
      (await bare.inject('/api/v1/reservation/health')).statusCode,
      200,
    );
    assert.equal(
      (await bare.inject(`/api/v1/reservation/events/${id}/availability`))
        .statusCode,
      503,
    );
  } finally {
    await bare.close();
  }
});
test('reseed preserves consumed/closed inventory and reports static conflicts', async () => {
  const initial = initialCapacity(id, 3, now);
  let current;
  const client = {
    async send(command) {
      if (command.constructor.name === 'GetCommand') return { Item: current };
      if (current) {
        const error = new Error();
        error.name = 'ConditionalCheckFailedException';
        throw error;
      }
      current = structuredClone(command.input.Item);
      return {};
    },
  };
  assert.equal(
    (await seedInventory(client, [initial], 'fixture-capacity')).inserted,
    1,
  );
  current.remainingCapacity = 1;
  current.state = 'closed';
  assert.equal(
    (await seedInventory(client, [initial], 'fixture-capacity')).unchanged,
    1,
  );
  assert.equal(current.remainingCapacity, 1);
  assert.equal(current.state, 'closed');
  assert.deepEqual(
    (
      await seedInventory(
        client,
        [{ ...initial, totalCapacity: 4, remainingCapacity: 4 }],
        'fixture-capacity',
      )
    ).conflicts,
    [id],
  );
  assert.throws(
    () => capacityRow({ ...initial, remainingCapacity: 4 }),
    code('DEPENDENCY_UNAVAILABLE'),
  );
  assert.throws(
    () => capacityRow({ ...initial, eventId: [id] }),
    code('DEPENDENCY_UNAVAILABLE'),
  );
});
