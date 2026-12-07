import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import Ajv from 'ajv';
import { generateKeyPairSync, sign } from 'node:crypto';
import { confirmedEvent } from '../../services/reservation/src/publication.ts';
import { createReservationService } from '../../services/reservation/src/domain.ts';
import {
  fingerprint,
  reservationId,
  confirmationRow,
} from '../../services/reservation/src/model.ts';
import { createStore as reservationStore } from '../../services/reservation/src/store.ts';
import {
  createPublisher,
  publisherStore,
} from '../../services/reservation/src/publisher.ts';
import { queueConfig } from '../../services/reservation/src/queue.ts';
import {
  parseEvent,
  TicketingError,
  publicTickets,
} from '../../services/ticketing/src/model.ts';
import { createTicketing } from '../../services/ticketing/src/domain.ts';
import { createConsumer } from '../../services/ticketing/src/consumer.ts';
import { sourceQueueArn } from '../../services/ticketing/src/runtime.ts';
import { buildApp } from '../../services/ticketing/src/app.ts';
import {
  createAccessVerifier,
  authorizeWith,
} from '../../services/ticketing/src/access.ts';
import {
  databaseConfig,
  createStore,
} from '../../services/ticketing/src/store.ts';
const id = '10000000-0000-4000-8000-000000000001',
  now = '2026-12-02T00:00:00.000Z',
  subject = 'synthetic-attendee';
function confirmation(key = 'issuance-key') {
  const rid = reservationId(subject, key);
  return {
    reservationId: rid,
    eventId: id,
    quantity: 3,
    attendeeSubject: subject,
    fingerprint: fingerprint(id, 3),
    status: 'confirmed',
    createdAt: now,
    publicationState: 'PENDING',
    pendingKey: now + '#' + rid,
  };
}
const code = (value) => (error) => error.code === value;
test('pending publication is in the same conditional transaction as confirmation/capacity; replay preserves SENT', async () => {
  let command;
  const row = confirmation();
  await reservationStore(
    {
      async send(v) {
        command = v;
      },
    },
    {
      capacityTable: 'fixture-capacity',
      reservationTable: 'fixture-reservations',
    },
  ).confirm(row, new AbortController().signal);
  assert.equal(command.input.TransactItems.length, 2);
  assert.equal(
    command.input.TransactItems[1].Put.Item.publicationState,
    'PENDING',
  );
  assert.equal(
    command.input.TransactItems[1].Put.Item.pendingKey,
    row.pendingKey,
  );
  assert(
    command.input.TransactItems[0].Update.ConditionExpression.includes(
      'remainingCapacity >= :quantity',
    ),
  );
  const sent = { ...row, publicationState: 'SENT', publishedAt: now };
  delete sent.pendingKey;
  confirmationRow(sent);
  const service = createReservationService({
    store: {
      async reservation() {
        return sent;
      },
      async confirm() {
        assert.fail('Replay wrote again');
      },
    },
    catalogue: {
      async get() {
        assert.fail('Replay called dependency');
      },
    },
  });
  const replay = await service.confirm(
    { subject, role: 'attendee' },
    { eventId: id, quantity: 3, idempotencyKey: 'issuance-key' },
  );
  assert.deepEqual(replay, sent);
  const invalid = { ...row, pendingKey: 'invalid' };
  assert.throws(() => confirmationRow(invalid));
  const legacy = { ...row };
  delete legacy.publicationState;
  delete legacy.pendingKey;
  assert.equal(confirmationRow(legacy), legacy);
});
test('producer and consumer conform to the independent versioned schema and reject meaningful invalid envelopes', async () => {
  const validate = new Ajv({ strict: true }).compile(
    JSON.parse(
      await readFile('contracts/events/reservation-confirmed-v1.json', 'utf8'),
    ),
  );
  const event = confirmedEvent(confirmation());
  assert(validate(event));
  assert.deepEqual(parseEvent(JSON.stringify(event)), event);
  assert.deepEqual(confirmedEvent(confirmation()), event);
  for (const bad of [
    { ...event, schemaVersion: 2 },
    { ...event, eventType: 'Unknown' },
    { ...event, correlationId: 'res_' + '0'.repeat(64) },
    { ...event, eventId: 'ev_' + '0'.repeat(64) },
    { ...event, occurredAt: 'not-a-time' },
    { ...event, extra: 'caller' },
    { ...event, data: { ...event.data, quantity: 0 } },
    { ...event, data: { ...event.data, quantity: 11 } },
    { ...event, data: { ...event.data, attendeeSubject: 'unsafe space' } },
    { ...event, data: { ...event.data, access: 'not-allowed' } },
  ])
    assert.throws(() => parseEvent(bad), code('INVALID_EVENT'));
  assert.throws(() => parseEvent(' '.repeat(8193)), code('INVALID_EVENT'));
});
function publicationFixture() {
  const row = confirmation(),
    rows = new Map([[row.reservationId, row]]),
    sent = [];
  let sendFails = false,
    markFails = false;
  const store = {
    async pending() {
      return [...rows.keys()].map((reservationId) => ({ reservationId }));
    },
    async read(id) {
      return rows.get(id);
    },
    async mark(id, old, blocked) {
      if (markFails) {
        markFails = false;
        throw Error('Lost mark response');
      }
      const current = rows.get(id);
      if (current.publicationState !== 'PENDING')
        throw Error('Conditional failure');
      if (blocked) {
        current.publicationState = 'BLOCKED';
        current.publicationError = 'INVALID_CONFIRMATION';
      } else {
        current.publicationState = 'SENT';
        current.publishedAt = now;
      }
      delete current.pendingKey;
    },
  };
  return {
    row,
    rows,
    sent,
    store,
    set sendFails(v) {
      sendFails = v;
    },
    set markFails(v) {
      markFails = v;
    },
    publisher: createPublisher({
      store,
      send: async (body) => {
        if (sendFails) throw Error('Transport unavailable');
        sent.push(JSON.parse(body));
      },
    }),
  };
}
test('send failure retains pending work; send/mark ambiguity safely republishes stable event', async () => {
  const f = publicationFixture();
  f.sendFails = true;
  assert.equal((await f.publisher()).retry, 1);
  assert.equal(f.row.publicationState, 'PENDING');
  f.sendFails = false;
  f.markFails = true;
  assert.equal((await f.publisher()).retry, 1);
  assert.equal(f.row.publicationState, 'PENDING');
  assert.equal((await f.publisher()).sent, 1);
  assert.deepEqual(f.sent[0], f.sent[1]);
  assert.equal(f.row.publicationState, 'SENT');
  assert.equal((await f.publisher()).skipped, 1);
});
test('malformed candidate is conditionally blocked without business repair; healthy work proceeds and each invocation is bounded', async () => {
  const f = publicationFixture();
  f.row.quantity = 0;
  const healthy = confirmation('healthy-key');
  f.rows.set(healthy.reservationId, healthy);
  const result = await f.publisher();
  assert.equal(result.blocked, 1);
  assert.equal(result.sent, 1);
  assert.equal(f.row.quantity, 0);
  assert.equal(f.row.publicationState, 'BLOCKED');
  assert(!f.row.pendingKey);
  const many = publicationFixture();
  for (let i = 0; i < 8; i++) {
    const r = confirmation('extra-key-' + i);
    many.rows.set(r.reservationId, r);
  }
  assert.equal((await many.publisher()).sent, 5);
  const q = [];
  const s = publisherStore(
    {
      async send(command) {
        q.push(command);
        return { Items: [] };
      },
    },
    'owned-reservations',
  );
  await s.pending(new AbortController().signal);
  assert.equal(q[0].constructor.name, 'QueryCommand');
  assert.equal(q[0].input.IndexName, 'pending-publication');
  assert.equal(q[0].input.Limit, 5);
});
test('concurrent publishers may duplicate sends without corrupting SENT state', async () => {
  const f = publicationFixture();
  await Promise.all([f.publisher(), f.publisher()]);
  assert.equal(f.row.publicationState, 'SENT');
  assert(f.sent.length >= 1 && f.sent.length <= 2);
  assert(f.sent.every((e) => e.eventId === f.sent[0].eventId));
});
function ticketFixture(ambiguous = false) {
  const rows = new Map(),
    entries = new Map();
  let inserts = 0;
  const store = {
    async readEntry(id) {
      return entries.get(id);
    },
    async accept(row, i, e) {
      if (entries.has(e.ticketId)) throw Error('Conflict');
      row.tickets[i] = {
        ...row.tickets[i],
        status: 'used',
        usedAt: e.acceptedAt,
      };
      entries.set(e.ticketId, e);
    },
    async read(id) {
      return rows.get(id);
    },
    async insert(row) {
      inserts++;
      if (rows.has(row.reservationId)) throw Error('ConditionalCheckFailed');
      rows.set(row.reservationId, row);
      if (ambiguous) throw Error('Committed response lost');
    },
  };
  return {
    rows,
    get inserts() {
      return inserts;
    },
    service: createTicketing({ store, clock: () => new Date(now) }),
  };
}
test('concurrent and ambiguous writes preserve one complete durable ticket set and winning IDs', async () => {
  const event = confirmedEvent(confirmation()),
    f = ticketFixture();
  const values = await Promise.all(
    Array.from({ length: 5 }, () => f.service.issue(event)),
  );
  assert.equal(f.rows.size, 1);
  assert.equal(values[0].tickets.length, 3);
  assert.equal(new Set(values[0].tickets.map((t) => t.ticketId)).size, 3);
  assert.deepEqual(
    values[0].tickets.map((t) => t.sequence),
    [1, 2, 3],
  );
  for (const v of values) assert.deepEqual(v, values[0]);
  const a = ticketFixture(true),
    first = await a.service.issue(event);
  assert.deepEqual(await a.service.issue(event), first);
  assert.equal(a.rows.size, 1);
  const reordered = {
    ...event,
    data: {
      quantity: 3,
      attendeeSubject: subject,
      eventId: id,
      reservationId: event.data.reservationId,
    },
  };
  assert.deepEqual(await a.service.issue(reordered), first);
  await assert.rejects(
    a.service.issue({ ...event, data: { ...event.data, quantity: 2 } }),
    code('SOURCE_CONFLICT'),
  );
  assert.deepEqual([...a.rows.values()][0], first);
});
test('partial batches acknowledge only durable valid records and reject wrong source/unsupported/conflicting events', async () => {
  const f = ticketFixture(),
    event = confirmedEvent(confirmation()),
    arn =
      'arn:aws:sqs:eu-west-1:123456789012:eventsphere-unit-reservation-confirmed';
  await f.service.issue(event);
  const record = (messageId, body = event) => ({
    messageId,
    eventSource: 'aws:sqs',
    eventSourceARN: arn,
    body: JSON.stringify(body),
  });
  const result = await createConsumer(
    f.service,
    arn,
  )([
    record('good'),
    record('unsupported', { ...event, schemaVersion: 2 }),
    record('conflict', { ...event, data: { ...event.data, quantity: 2 } }),
    { ...record('foreign'), eventSourceARN: arn + '-other' },
  ]);
  assert.deepEqual(result.batchItemFailures, [
    { itemIdentifier: 'unsupported' },
    { itemIdentifier: 'conflict' },
    { itemIdentifier: 'foreign' },
  ]);
  assert.equal(f.rows.size, 1);
});
test('Ticketing owns only its configured table and AWS configs reject fallback', async () => {
  assert.throws(() => databaseConfig({}));
  assert.throws(() =>
    databaseConfig({
      DEPLOYMENT_ENV: 'aws',
      DYNAMODB_ENDPOINT: 'http://127.0.0.1:4566',
    }),
  );
  const calls = [],
    store = createStore(
      {
        async send(command) {
          calls.push(command);
          return {};
        },
      },
      'owned-ticket-sets',
    );
  await store.read('res_' + 'a'.repeat(64), new AbortController().signal);
  await store.insert({ reservationId: 'test' }, new AbortController().signal);
  assert(calls.every((c) => c.input.TableName === 'owned-ticket-sets'));
  assert.equal(calls[0].input.ConsistentRead, true);
  assert.equal(
    calls[1].input.ConditionExpression,
    'attribute_not_exists(reservationId)',
  );
  const env = {
    DEPLOYMENT_ENV: 'aws',
    DEPLOYMENT_REGION: 'eu-west-1',
    DEPLOYMENT_PREFIX: 'eventsphere-unit',
    DEPLOYMENT_ACCOUNT_ID: '123456789012',
    AWS_LAMBDA_FUNCTION_NAME: 'eventsphere-unit-reservation-publisher',
    AWS_REGION: 'eu-west-1',
    AWS_ACCESS_KEY_ID: 'fixture-access',
    AWS_SECRET_ACCESS_KEY: 'fixture-secret',
    AWS_SESSION_TOKEN: 'fixture-session',
    RESERVATION_CAPACITY_TABLE: 'eventsphere-unit-reservation-capacity',
    RESERVATION_TABLE_NAME: 'eventsphere-unit-reservations',
    RESERVATION_QUEUE_ARN:
      'arn:aws:sqs:eu-west-1:123456789012:eventsphere-unit-reservation-confirmed',
    RESERVATION_QUEUE_URL:
      'https://sqs.eu-west-1.amazonaws.com/123456789012/eventsphere-unit-reservation-confirmed',
  };
  assert.equal(queueConfig(env).queueUrl, env.RESERVATION_QUEUE_URL);
  const ticketEnv = {
    ...env,
    AWS_LAMBDA_FUNCTION_NAME: 'eventsphere-unit-ticketing',
    TICKETING_TABLE_NAME: 'eventsphere-unit-ticket-sets',
    TICKETING_ENTRY_TABLE_NAME: 'eventsphere-unit-ticket-entries',
  };
  assert.equal(databaseConfig(ticketEnv).region, 'eu-west-1');
  assert.equal(sourceQueueArn(ticketEnv), env.RESERVATION_QUEUE_ARN);
  for (const bad of [
    { DEPLOYMENT_ENV: 'local' },
    { DEPLOYMENT_ENV: 'other' },
    { DYNAMODB_ENDPOINT: 'http://127.0.0.1:4566' },
    { AWS_ENDPOINT_URL_DYNAMODB: 'https://foreign.example' },
    { TICKETING_TABLE_NAME: 'foreign-table' },
    { AWS_LAMBDA_FUNCTION_NAME: 'foreign-function' },
    { RESERVATION_QUEUE_ARN: env.RESERVATION_QUEUE_ARN + '-other' },
  ])
    assert.throws(() => sourceQueueArn({ ...ticketEnv, ...bad }));
  for (const bad of [
    { DEPLOYMENT_ENV: 'local' },
    { DEPLOYMENT_ENV: 'other' },
    { SQS_ENDPOINT: 'http://127.0.0.1:4566' },
    { RESERVATION_QUEUE_URL: env.RESERVATION_QUEUE_URL + '-other' },
    { RESERVATION_QUEUE_ARN: env.RESERVATION_QUEUE_ARN + '-other' },
  ])
    assert.throws(() => queueConfig({ ...env, ...bad }));
});
test('Ticketing verifies real signed access claims, owner/role denials, safe DTO and HTTP Records isolation', async () => {
  const env = {
      DEPLOYMENT_ENV: 'aws',
      DEPLOYMENT_REGION: 'ap-south-1',
      COGNITO_POOL_ID: 'ap-south-1_UnitPool',
      COGNITO_CLIENT_ID: 'unitclient123456789',
    },
    verifier = createAccessVerifier(env),
    { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
    });
  verifier.cacheJwks({
    keys: [
      {
        ...publicKey.export({ format: 'jwk' }),
        kid: 'unit',
        alg: 'RS256',
        use: 'sig',
      },
    ],
  });
  const token = (extra = {}) => {
    const enc = (v) => Buffer.from(JSON.stringify(v)).toString('base64url'),
      h = enc({ alg: 'RS256', kid: 'unit' }),
      p = enc({
        iss: 'https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_UnitPool',
        client_id: env.COGNITO_CLIENT_ID,
        sub: subject,
        token_use: 'access',
        exp: Math.floor(Date.now() / 1000) + 600,
        'cognito:groups': ['attendee'],
        ...extra,
      }),
      body = h + '.' + p;
    return (
      body +
      '.' +
      sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')
    );
  };
  const f = ticketFixture(),
    row = await f.service.issue(confirmedEvent(confirmation())),
    app = buildApp({
      service: f.service,
      authenticate: authorizeWith(verifier),
    }),
    url = '/api/v1/ticketing/reservations/' + row.reservationId + '/tickets';
  try {
    const get = (access) =>
      app.inject({
        url,
        headers: access ? { authorization: 'Bearer ' + access } : {},
      });
    const own = await get(token());
    assert.equal(own.statusCode, 200);
    assert.deepEqual(own.json(), { ticketSet: publicTickets(row) });
    assert(!own.body.includes(subject));
    assert(!own.body.includes('sourceFingerprint'));
    assert.equal(own.headers['cache-control'], 'no-store');
    assert.equal((await get()).statusCode, 401);
    for (const claims of [
      { client_id: 'otherclient' },
      { exp: 1 },
      {
        iss: 'https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_OtherPool',
      },
    ])
      assert.equal((await get(token(claims))).statusCode, 401);
    const entryUrl = url + '/' + row.tickets[0].ticketId + '/entry';
    const post = (access) =>
      app.inject({
        method: 'POST',
        url: entryUrl,
        headers: {
          ...(access ? { authorization: 'Bearer ' + access } : {}),
          'idempotency-key': 'signed-entry-0001',
        },
        payload: { eventId: id },
      });
    assert.equal((await post()).statusCode, 401);
    assert.equal(
      (await post(token({ token_use: 'id', aud: env.COGNITO_CLIENT_ID })))
        .statusCode,
      401,
    );
    assert.equal((await post(token({ exp: 1 }))).statusCode, 401);
    for (const group of ['attendee', 'organiser'])
      assert.equal(
        (await post(token({ 'cognito:groups': [group] }))).statusCode,
        403,
      );
    const accepted = await post(
      token({ 'cognito:groups': ['attendee', 'venue-staff'] }),
    );
    assert.equal(accepted.statusCode, 200);
    assert.equal(accepted.json().entry.replayed, false);
    assert.equal(
      (await post(token({ 'cognito:groups': ['venue-staff'] }))).json().entry
        .replayed,
      true,
    );
    const valid = token();
    assert.equal(
      (await get(valid.slice(0, -12) + 'AAAAAAAAAAAA')).statusCode,
      401,
    );
    assert.equal(
      (await get(token({ token_use: 'id', aud: env.COGNITO_CLIENT_ID })))
        .statusCode,
      401,
    );
    assert.equal(
      (await get(token({ sub: 'another-attendee' }))).statusCode,
      404,
    );
    for (const role of ['organiser', 'venue-staff'])
      assert.equal(
        (await get(token({ 'cognito:groups': [role] }))).statusCode,
        403,
      );
    assert.equal(
      (await app.inject('/api/v1/ticketing/health')).statusCode,
      200,
    );
    assert.equal(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/ticketing/issue',
          payload: { Records: [{ body: 'must not dispatch' }] },
        })
      ).statusCode,
      404,
    );
  } finally {
    await app.close();
  }
  const closed = buildApp({ service: f.service });
  try {
    assert.equal((await closed.inject(url)).statusCode, 503);
  } finally {
    await closed.close();
  }
  assert(new TicketingError('NOT_FOUND'));
});

test('Ticketing dependency failures return controlled 503 while health stays network-free', async () => {
  const app = buildApp({
    authenticate: async () => ({ subject, role: 'attendee' }),
    service: createTicketing({
      store: {
        async read() {
          throw new TicketingError('DEPENDENCY_UNAVAILABLE');
        },
        async insert() {
          throw Error();
        },
      },
    }),
  });
  try {
    const r = await app.inject(
      '/api/v1/ticketing/reservations/res_' + 'a'.repeat(64) + '/tickets',
    );
    assert.equal(r.statusCode, 503);
    assert.equal(r.json().error.code, 'DEPENDENCY_UNAVAILABLE');
    assert.equal(r.headers['cache-control'], 'no-store');
    assert(r.headers['x-request-id']);
    assert.equal(
      (await app.inject('/api/v1/ticketing/health')).statusCode,
      200,
    );
  } finally {
    await app.close();
  }
});
