import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateKeyPairSync, sign } from 'node:crypto';
import https from 'node:https';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import {
  createAccessVerifier,
  authorizeWith,
} from '../../services/reservation/src/access.ts';
import { buildApp } from '../../services/reservation/src/app.ts';
import { createReservationService } from '../../services/reservation/src/domain.ts';
import { ReservationError } from '../../services/reservation/src/model.ts';
import {
  databaseConfig as catalogueConfig,
  createRepository,
} from '../../services/catalogue/src/repository.ts';
import {
  databaseConfig as reservationConfig,
  createStore,
} from '../../services/reservation/src/store.ts';
import {
  createCatalogue,
  catalogueBase,
} from '../../services/reservation/src/catalogue.ts';
const region = 'eu-west-1',
  prefix = 'eventsphere-unit-pilot',
  pool = region + '_UnitPool',
  client = 'unitpublicclient123456',
  subject = '11111111-1111-4111-8111-111111111111',
  id = '10000000-0000-4000-8000-000000000001';
const env = {
  DEPLOYMENT_ENV: 'aws',
  DEPLOYMENT_REGION: region,
  DEPLOYMENT_PREFIX: prefix,
  COGNITO_POOL_ID: pool,
  COGNITO_CLIENT_ID: client,
};
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const jwk = {
  ...publicKey.export({ format: 'jwk' }),
  kid: 'unit-key',
  alg: 'RS256',
  use: 'sig',
};
const verifier = createAccessVerifier(env);
verifier.cacheJwks({ keys: [jwk] });
const authenticate = authorizeWith(verifier);
const encode = (value) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');
function signed(overrides = {}) {
  const now = Math.floor(Date.now() / 1000),
    header = encode({ alg: 'RS256', typ: 'JWT', kid: 'unit-key' }),
    body = encode({
      iss: `https://cognito-idp.${region}.amazonaws.com/${pool}`,
      client_id: client,
      sub: subject,
      token_use: 'access',
      iat: now,
      exp: now + 300,
      'cognito:groups': ['attendee'],
      ...overrides,
    }),
    input = header + '.' + body;
  return (
    input +
    '.' +
    sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url')
  );
}
const code = (expected) => (error) =>
  error instanceof ReservationError && error.code === expected;
test('real Cognito verifier accepts a locally signed access JWT without network/JWKS pinning in runtime', async (t) => {
  const network = t.mock.method(https, 'request', () => {
    throw new Error('Offline test must not use a live Cognito service');
  });
  assert.deepEqual(await authenticate('Bearer ' + signed()), {
    subject,
    groups: ['attendee'],
  });
  assert.equal(network.mock.callCount(), 0);
});
test('tampering, expiry, wrong issuer/client/token use and ID tokens are rejected', async () => {
  const original = signed(),
    parts = original.split('.');
  parts[1] = encode({
    iss: `https://cognito-idp.${region}.amazonaws.com/${pool}`,
    client_id: client,
    token_use: 'access',
    sub: 'tampered',
    exp: 9999999999,
  });
  for (const value of [
    parts.join('.'),
    signed({ exp: 1 }),
    signed({
      iss: `https://cognito-idp.${region}.amazonaws.com/${region}_OtherPool`,
    }),
    signed({ client_id: 'otherclient123456' }),
    signed({ token_use: 'refresh' }),
    signed({ token_use: 'id', aud: client, client_id: undefined }),
  ])
    await assert.rejects(
      authenticate('Bearer ' + value),
      code('UNAUTHENTICATED'),
    );
});
test('missing/malformed bearer never calls a verifier; groups and dependency failures fail closed', async () => {
  let calls = 0;
  const auth = authorizeWith({
    async verify() {
      calls++;
      return { sub: subject, 'cognito:groups': ['organiser'] };
    },
  });
  for (const value of [
    undefined,
    '',
    'Basic private',
    'Bearer unsigned',
    'Bearer ' + 'a'.repeat(9000),
  ])
    await assert.rejects(auth(value), code('UNAUTHENTICATED'));
  assert.equal(calls, 0);
  assert.deepEqual(await auth('Bearer a.b.c'), {
    subject,
    groups: ['organiser'],
  });
  await assert.rejects(
    authorizeWith({
      async verify() {
        throw new Error('private network detail');
      },
    })('Bearer a.b.c'),
    code('DEPENDENCY_UNAVAILABLE'),
  );
});
test('AWS configuration requires owned names/region/role or explicit project files and rejects emulator/dummy fallback', async () => {
  const lambda = {
    ...env,
    AWS_REGION: region,
    AWS_ACCESS_KEY_ID: 'unit-access-value',
    AWS_SECRET_ACCESS_KEY: 'unit-private-test-value',
    AWS_SESSION_TOKEN: 'unit-session-value',
  };
  const cat = {
    ...lambda,
    AWS_LAMBDA_FUNCTION_NAME: prefix + '-catalogue',
    CATALOGUE_TABLE_NAME: prefix + '-catalogue-events',
  };
  const res = {
    ...lambda,
    AWS_LAMBDA_FUNCTION_NAME: prefix + '-reservation',
    RESERVATION_CAPACITY_TABLE: prefix + '-reservation-capacity',
    RESERVATION_TABLE_NAME: prefix + '-reservations',
  };
  assert.equal(catalogueConfig(cat).endpoint, undefined);
  assert.equal(reservationConfig(res).endpoint, undefined);
  assert.equal(catalogueConfig(cat).region, region);
  for (const override of [
    { DEPLOYMENT_ENV: undefined },
    { DEPLOYMENT_ENV: 'other' },
    { DYNAMODB_ENDPOINT: 'http://127.0.0.1:4566' },
    { AWS_ENDPOINT_URL_DYNAMODB: 'http://127.0.0.1:4566' },
    { AWS_ACCESS_KEY_ID: 'test' },
    { DEPLOYMENT_REGION: 'us-east-1' },
    { DEPLOYMENT_PREFIX: 'other' },
  ]) {
    assert.throws(() => catalogueConfig({ ...cat, ...override }));
    assert.throws(() => reservationConfig({ ...res, ...override }));
  }
  assert.throws(() =>
    reservationConfig({ ...res, RESERVATION_TABLE_NAME: 'unrelated' }),
  );
  const native = {
    ...env,
    AWS_PROFILE: 'eventsphere-pilot',
    AWS_SHARED_CREDENTIALS_FILE: path.resolve('.local/aws/credentials'),
    AWS_CONFIG_FILE: path.resolve('.local/aws/config'),
    CATALOGUE_TABLE_NAME: cat.CATALOGUE_TABLE_NAME,
  };
  assert.equal(catalogueConfig(native).location, 'native');
  assert.throws(() =>
    catalogueConfig({ ...native, AWS_CONFIG_FILE: 'outside-project' }),
  );
  const calls = [];
  const fake = {
    async send(command) {
      calls.push(command.input);
      return { Items: [] };
    },
  };
  await createRepository(fake, 3000, cat.CATALOGUE_TABLE_NAME).list(2);
  await createStore(fake, {
    capacityTable: res.RESERVATION_CAPACITY_TABLE,
    reservationTable: res.RESERVATION_TABLE_NAME,
  }).capacity(id, new AbortController().signal);
  assert.deepEqual(
    calls.map((row) => row.TableName),
    [cat.CATALOGUE_TABLE_NAME, res.RESERVATION_CAPACITY_TABLE],
  );
});
test('AWS Catalogue transport is verified HTTPS, no redirects, bounded and does not forward bearer credentials', async (t) => {
  const base = `https://unitapi123.execute-api.${region}.amazonaws.com/pilot`;
  assert.equal(
    catalogueBase({ ...env, CATALOGUE_GATEWAY_BASE_URL: base }),
    base,
  );
  for (const bad of [
    base.replace('https:', 'http:'),
    base.replace(region, 'us-east-1'),
    base + '/extra',
    'http://127.0.0.1:4566/_aws/execute-api/unit/local',
  ])
    assert.throws(() =>
      catalogueBase({ ...env, CATALOGUE_GATEWAY_BASE_URL: bad }),
    );
  let status = 200,
    calls = 0;
  t.mock.method(https, 'get', (url, options, callback) => {
    calls++;
    assert(url.startsWith(base));
    assert.equal(options.headers?.Authorization, undefined);
    assert(options.signal instanceof AbortSignal);
    const request = new EventEmitter();
    queueMicrotask(() => {
      const response = new EventEmitter();
      response.statusCode = status;
      callback(response);
      response.emit(
        'data',
        Buffer.from(
          JSON.stringify({
            event: {
              eventId: id,
              title: 'Test',
              description: 'Synthetic',
              venue: 'Test',
              startsAt: '2099-01-01T00:00:00.000Z',
            },
          }),
        ),
      );
      response.emit('end');
    });
    return request;
  });
  const dep = createCatalogue(base, 'aws', region);
  assert.equal((await dep.get(id, new AbortController().signal)).eventId, id);
  status = 302;
  await assert.rejects(
    dep.get(id, new AbortController().signal),
    code('DEPENDENCY_UNAVAILABLE'),
  );
  assert.equal(calls, 2);
});
test('AWS HTTP confirmation/owner contracts preserve domain replay and never expose internal fields', async () => {
  const records = new Map();
  let remaining = 5,
    writes = 0;
  const domain = createReservationService({
    store: {
      async capacity() {
        return {
          eventId: id,
          totalCapacity: 5,
          remainingCapacity: remaining,
          state: 'open',
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
        };
      },
      async reservation(key) {
        return records.get(key);
      },
      async confirm(row) {
        writes++;
        remaining -= row.quantity;
        records.set(row.reservationId, row);
      },
    },
    catalogue: {
      async get() {
        return {
          eventId: id,
          title: 'Test',
          description: 'Test',
          venue: 'Test',
          startsAt: '2099-01-01T00:00:00.000Z',
        };
      },
    },
  });
  const app = buildApp({ mode: 'aws', service: domain, authenticate });
  const headers = {
    authorization: 'Bearer ' + signed(),
    'idempotency-key': 'unit-http-key',
  };
  const post = (payload) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/reservation/reservations',
      headers,
      payload,
    });
  try {
    const first = await post({ eventId: id, quantity: 2 });
    assert.equal(first.statusCode, 200);
    const receipt = first.json().reservation;
    assert.deepEqual(Object.keys(receipt).sort(), [
      'createdAt',
      'eventId',
      'quantity',
      'reservationId',
      'status',
    ]);
    assert(!first.body.includes(subject));
    assert(!first.body.includes('fingerprint'));
    assert.equal(first.headers['cache-control'], 'no-store');
    assert.deepEqual(
      (await post({ eventId: id, quantity: 2 })).json(),
      first.json(),
    );
    assert.equal(writes, 1);
    assert.equal(remaining, 3);
    assert.equal((await post({ eventId: id, quantity: 1 })).statusCode, 409);
    const get = (token) =>
      app.inject({
        url: '/api/v1/reservation/reservations/' + receipt.reservationId,
        headers: { authorization: 'Bearer ' + token },
      });
    assert.equal((await get(signed())).statusCode, 200);
    assert.equal(
      (await get(signed({ sub: '22222222-2222-4222-8222-222222222222' })))
        .statusCode,
      404,
    );
    for (const groups of [['organiser'], ['venue-staff'], []])
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/reservation/reservations',
            headers: {
              ...headers,
              authorization: 'Bearer ' + signed({ 'cognito:groups': groups }),
            },
            payload: { eventId: id, quantity: 1 },
          })
        ).statusCode,
        403,
      );
    for (const payload of [
      { eventId: id, quantity: 1, attendeeId: 'caller' },
      { eventId: id, quantity: 1, role: 'attendee' },
      { eventId: id, quantity: 11 },
      { eventId: 'bad', quantity: 1 },
    ])
      assert.equal((await post(payload)).statusCode, 400);
    assert.equal(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/reservation/reservations',
          payload: { eventId: id, quantity: 1 },
          headers: { 'x-attendee-id': 'caller' },
        })
      ).statusCode,
      401,
    );
    assert.equal(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/reservation/reservations',
          payload: { eventId: id, quantity: 1 },
          headers: {
            ...headers,
            authorization: 'Bearer ' + signed({ token_use: 'id', aud: client }),
          },
        })
      ).statusCode,
      401,
    );
    assert.equal(
      (await post({ eventId: id, quantity: 1, extra: 'x'.repeat(3000) }))
        .statusCode,
      413,
    );
    assert.equal(
      (await app.inject('/api/v1/reservation/health')).statusCode,
      200,
    );
    assert.equal(
      (await app.inject(`/api/v1/reservation/events/${id}/availability`))
        .statusCode,
      200,
    );
  } finally {
    await app.close();
  }
});
test('local mode never registers protected routes even with a verifier supplied', async () => {
  const app = buildApp({ mode: 'local', authenticate });
  try {
    for (const method of ['GET', 'POST'])
      assert.equal(
        (await app.inject({ method, url: '/api/v1/reservation/reservations' }))
          .statusCode,
        404,
      );
  } finally {
    await app.close();
  }
});
