import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createManagement,
  ownedDto,
  ownerCursor,
  ownerListInput,
} from '../../services/catalogue/src/management.ts';
import {
  createCapacityManagement,
  capacityDto,
} from '../../services/reservation/src/capacity-management.ts';
import { createManagementStore } from '../../services/catalogue/src/management-store.ts';
import { createStore } from '../../services/reservation/src/store.ts';
import { buildApp as catalogueApp } from '../../services/catalogue/src/app.ts';
import { buildApp as reservationApp } from '../../services/reservation/src/app.ts';
import {
  createAccessVerifier,
  authorizeWith,
} from '../../services/catalogue/src/access.ts';
import {
  createAccessVerifier as resVerifier,
  authorizeWith as resAuth,
} from '../../services/reservation/src/access.ts';
import { generateKeyPairSync, sign } from 'node:crypto';
const a = { subject: 'synthetic-organiser-a', groups: ['organiser'] },
  b = { subject: 'synthetic-organiser-b', groups: ['organiser'] },
  now = '2026-12-03T00:00:00.000Z',
  id = '10000000-0000-4000-8000-000000000001';
const fields = {
  title: 'Synthetic workshop',
  description: 'Synthetic organiser fixture',
  venue: 'Demo hall',
  startsAt: '2027-01-20T10:00:00.000Z',
};
const code = (c) => (e) => e.code === c;
function fixture() {
  const events = new Map(),
    capacities = new Map(),
    calls = [];
  const clone = structuredClone;
  const eventStore = {
    async read(id) {
      return clone(events.get(id));
    },
    async list(owner, limit, key) {
      const rows = [...events.values()]
        .filter((e) => e.organiserId === owner)
        .sort((a, b) => a.listingKey.localeCompare(b.listingKey));
      const start = key
        ? rows.findIndex((r) => r.eventId === key.eventId) + 1
        : 0;
      const items = rows.slice(start, start + limit);
      const last = items.at(-1);
      return {
        items: clone(items),
        key:
          start + limit < rows.length
            ? {
                eventId: last.eventId,
                organiserId: owner,
                listingKey: last.listingKey,
              }
            : undefined,
      };
    },
    async insert(row) {
      if (events.has(row.eventId)) throw { code: 'VERSION_CONFLICT' };
      events.set(row.eventId, clone(row));
    },
    async edit(old, update) {
      const r = events.get(old.eventId);
      if (
        r.version !== old.version ||
        r.organiserId !== old.organiserId ||
        r.publicationStatus !== 'draft'
      )
        throw { code: 'VERSION_CONFLICT' };
      const next = { ...r, ...update, version: r.version + 1 };
      events.set(r.eventId, clone(next));
      return clone(next);
    },
  };
  const capStore = {
    async capacity(id) {
      return clone(capacities.get(id));
    },
    async initialise(row) {
      if (capacities.has(row.eventId)) throw { code: 'CONFIGURATION_CONFLICT' };
      capacities.set(row.eventId, clone(row));
    },
    async configure(old, total, state, time) {
      const r = capacities.get(old.eventId),
        delta = total - old.totalCapacity;
      if (
        r.organiserId !== old.organiserId ||
        r.configurationVersion !== old.configurationVersion ||
        r.totalCapacity !== old.totalCapacity ||
        r.remainingCapacity + delta < 0
      )
        throw { code: 'CONFIGURATION_CONFLICT' };
      const next = {
        ...r,
        totalCapacity: total,
        remainingCapacity: r.remainingCapacity + delta,
        state,
        configurationVersion: r.configurationVersion + 1,
        updatedAt: time,
      };
      capacities.set(r.eventId, clone(next));
      return clone(next);
    },
  };
  const management = createManagement({
    store: eventStore,
    clock: () => new Date(now),
    readiness: {
      async get(id, token) {
        calls.push(['readiness', token]);
        try {
          return capacityDto(
            await capacity.get(token === 'Bearer b.b.b' ? b : a, id),
          );
        } catch (e) {
          if (e.code === 'NOT_FOUND') return;
          throw e;
        }
      },
    },
  });
  const capacity = createCapacityManagement({
    store: capStore,
    clock: () => new Date(now),
    catalogue: {
      async get(id, token) {
        calls.push(['proof', token]);
        try {
          return {
            eventId: (
              await management.own(token === 'Bearer b.b.b' ? b : a, id)
            ).eventId,
          };
        } catch (e) {
          if (e.code === 'NOT_FOUND') return;
          throw e;
        }
      },
    },
  });
  return {
    events,
    capacities,
    calls,
    eventStore,
    capStore,
    management,
    capacity,
  };
}
test('server owner binding, strict draft fields, two organiser read/write/list isolation and cursor scope', async () => {
  const f = fixture(),
    e = await f.management.create(a, fields),
    other = await f.management.create(b, fields);
  assert.equal(e.organiserId, a.subject);
  assert.equal(e.version, 1);
  assert.equal(e.publicationStatus, 'draft');
  for (const op of [
    () => f.management.own(b, e.eventId),
    () => f.management.edit(b, e.eventId, { ...fields, expectedVersion: 1 }),
    () =>
      f.management.publish(
        b,
        e.eventId,
        { expectedVersion: 1 },
        'Bearer b.b.b',
      ),
  ])
    await assert.rejects(op(), code('NOT_FOUND'));
  assert.deepEqual(
    (await f.management.list(a, {})).items.map((e) => e.eventId),
    [e.eventId],
  );
  assert.equal(
    (await f.management.list(b, {})).items[0].eventId,
    other.eventId,
  );
  await f.management.create(a, { ...fields, title: 'Second' });
  const page = await f.management.list(a, { limit: '1' });
  assert(page.nextCursor);
  assert.equal(
    (await f.management.list(a, { limit: '1', cursor: page.nextCursor })).items
      .length,
    1,
  );
  assert.throws(
    () => ownerListInput({ cursor: page.nextCursor }, b.subject),
    code('BAD_REQUEST'),
  );
  for (const q of [{ limit: '21' }, { cursor: 'bad*' }, { owner: a.subject }])
    assert.throws(() => ownerListInput(q, a.subject), code('BAD_REQUEST'));
  assert.throws(() =>
    ownerCursor(
      { organiserId: b.subject, eventId: e.eventId, listingKey: e.listingKey },
      a.subject,
    ),
  );
  for (const extra of [
    { organiserId: b.subject },
    { publicationStatus: 'published' },
    { version: 1 },
    { listingKey: 'fake' },
    { startsAt: '2020-01-01T00:00:00.000Z' },
  ])
    await assert.rejects(
      f.management.create(a, { ...fields, ...extra }),
      code('BAD_REQUEST'),
    );
  assert(!('organiserId' in ownedDto(e)));
  assert(!('listingKey' in ownedDto(e)));
});
test('optimistic concurrent draft edits have one winner; publish readiness is bounded separate work with safe replay', async () => {
  const f = fixture(),
    e = await f.management.create(a, fields);
  const outcomes = await Promise.allSettled([
    f.management.edit(a, e.eventId, {
      ...fields,
      title: 'One',
      expectedVersion: 1,
    }),
    f.management.edit(a, e.eventId, {
      ...fields,
      title: 'Two',
      expectedVersion: 1,
    }),
  ]);
  assert.equal(outcomes.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(f.events.get(e.eventId).version, 2);
  await assert.rejects(
    f.management.publish(a, e.eventId, { expectedVersion: 2 }, 'Bearer a.a.a'),
    code('NOT_READY'),
  );
  assert.equal(f.events.get(e.eventId).publicationStatus, 'draft');
  await f.capacity.put(
    a,
    e.eventId,
    { totalCapacity: 4, state: 'closed', expectedVersion: 0 },
    'Bearer a.a.a',
  );
  await assert.rejects(
    f.management.publish(a, e.eventId, { expectedVersion: 2 }, 'Bearer a.a.a'),
    code('NOT_READY'),
  );
  await f.capacity.put(
    a,
    e.eventId,
    { totalCapacity: 4, state: 'open', expectedVersion: 1 },
    'Bearer a.a.a',
  );
  const published = await f.management.publish(
    a,
    e.eventId,
    { expectedVersion: 2 },
    'Bearer a.a.a',
  );
  const count = f.calls.length;
  assert.deepEqual(
    await f.management.publish(
      a,
      e.eventId,
      { expectedVersion: 2 },
      'Bearer a.a.a',
    ),
    published,
  );
  assert.equal(f.calls.length, count);
  await assert.rejects(
    f.management.edit(a, e.eventId, { ...fields, expectedVersion: 3 }),
    code('VERSION_CONFLICT'),
  );
  await f.capacity.put(
    a,
    e.eventId,
    { totalCapacity: 4, state: 'closed', expectedVersion: 2 },
    'Bearer a.a.a',
  );
  assert.equal(f.events.get(e.eventId).publicationStatus, 'published');
});
test('capacity requires owner proof only at creation, never adopts legacy fixture, rejects reset/foreign writes', async () => {
  const f = fixture(),
    e = await f.management.create(a, fields),
    body = { totalCapacity: 10, state: 'open', expectedVersion: 0 };
  await assert.rejects(
    f.capacity.put(b, e.eventId, body, 'Bearer b.b.b'),
    code('NOT_FOUND'),
  );
  const created = await f.capacity.put(a, e.eventId, body, 'Bearer a.a.a');
  assert.equal(created.remainingCapacity, 10);
  assert.equal(created.configurationVersion, 1);
  const proofCount = f.calls.length;
  await f.capacity.get(a, e.eventId);
  await f.capacity.put(
    a,
    e.eventId,
    { ...body, totalCapacity: 12, expectedVersion: 1 },
    'Bearer a.a.a',
  );
  assert.equal(f.calls.length, proofCount);
  const other = await f.management.create(b, fields);
  const edited = await f.management.edit(b, other.eventId, {
    ...fields,
    title: 'Organiser B draft',
    expectedVersion: 1,
  });
  assert.equal(edited.version, 2);
  await f.capacity.put(b, other.eventId, body, 'Bearer b.b.b');
  assert.equal((await f.capacity.get(b, other.eventId)).organiserId, b.subject);
  await assert.rejects(f.capacity.get(a, other.eventId), code('NOT_FOUND'));
  assert.equal(
    (
      await f.management.publish(
        b,
        other.eventId,
        { expectedVersion: 2 },
        'Bearer b.b.b',
      )
    ).publicationStatus,
    'published',
  );
  for (const fn of [
    () => f.capacity.get(b, e.eventId),
    () =>
      f.capacity.put(
        b,
        e.eventId,
        { ...body, expectedVersion: 2 },
        'Bearer b.b.b',
      ),
  ])
    await assert.rejects(fn(), code('NOT_FOUND'));
  await assert.rejects(
    f.capacity.put(a, e.eventId, body, 'Bearer a.a.a'),
    code('CONFIGURATION_CONFLICT'),
  );
  const legacy = { ...created };
  delete legacy.organiserId;
  delete legacy.configurationVersion;
  f.capacities.set(id, { ...legacy, eventId: id });
  await assert.rejects(
    f.capacity.put(a, id, body, 'Bearer a.a.a'),
    code('NOT_FOUND'),
  );
  for (const extra of [
    { remainingCapacity: 100 },
    { organiserId: a.subject },
    { expectedVersion: -1 },
    { totalCapacity: Infinity },
    { state: 'unknown' },
  ])
    await assert.rejects(
      f.capacity.put(a, e.eventId, { ...body, ...extra }, 'Bearer a.a.a'),
      code('BAD_REQUEST'),
    );
});
test('capacity arithmetic preserves booking consumption across increase/shrink/close/reopen and stale versions', async () => {
  const f = fixture(),
    e = await f.management.create(a, fields);
  await f.capacity.put(
    a,
    e.eventId,
    { totalCapacity: 10, state: 'open', expectedVersion: 0 },
    'Bearer a.a.a',
  );
  f.capacities.get(e.eventId).remainingCapacity = 6;
  let r = await f.capacity.put(
    a,
    e.eventId,
    { totalCapacity: 12, state: 'open', expectedVersion: 1 },
    'Bearer a.a.a',
  );
  assert.equal(r.remainingCapacity, 8);
  r = await f.capacity.put(
    a,
    e.eventId,
    { totalCapacity: 4, state: 'closed', expectedVersion: 2 },
    'Bearer a.a.a',
  );
  assert.equal(r.remainingCapacity, 0);
  await assert.rejects(
    f.capacity.put(
      a,
      e.eventId,
      { totalCapacity: 3, state: 'open', expectedVersion: 3 },
      'Bearer a.a.a',
    ),
    code('CONFIGURATION_CONFLICT'),
  );
  r = await f.capacity.put(
    a,
    e.eventId,
    { totalCapacity: 5, state: 'open', expectedVersion: 3 },
    'Bearer a.a.a',
  );
  assert.equal(r.remainingCapacity, 1);
  await assert.rejects(
    f.capacity.put(
      a,
      e.eventId,
      { totalCapacity: 10, state: 'open', expectedVersion: 3 },
      'Bearer a.a.a',
    ),
    code('CONFIGURATION_CONFLICT'),
  );
});
test('database commands use owner GSI and conditional draft/version writes; capacity arithmetic uses current remaining', async () => {
  const commands = [],
    db = {
      async send(c) {
        commands.push(c);
        return { Items: [], Attributes: {} };
      },
    },
    s = createManagementStore(db, 'owned-catalogue');
  await s.list(a.subject, 3);
  await s.edit(
    { eventId: id, organiserId: a.subject, version: 2 },
    { title: 'Next' },
    new AbortController().signal,
  );
  assert.equal(commands[0].input.IndexName, 'organiser-by-start');
  assert.equal(commands[0].input.Limit, 3);
  assert.equal(
    commands[1].input.ConditionExpression,
    'organiserId = :owner AND #version = :version AND #publication = :draft',
  );
  const cap = createStore(db, {
    capacityTable: 'fixture-capacity',
    reservationTable: 'fixture-reservations',
  });
  await cap.configure(
    {
      eventId: id,
      organiserId: a.subject,
      configurationVersion: 2,
      totalCapacity: 10,
    },
    6,
    'closed',
    now,
    new AbortController().signal,
  );
  const c = commands.at(-1).input;
  assert(
    c.UpdateExpression.includes(
      'remainingCapacity = remainingCapacity + :delta',
    ),
  );
  assert.equal(c.ExpressionAttributeValues[':delta'], -4);
  assert.equal(c.ExpressionAttributeValues[':reduction'], 4);
  assert(
    c.ConditionExpression.includes(
      'configurationVersion = :version AND totalCapacity = :oldTotal',
    ),
  );
});
test('Catalogue and Reservation independently verify real signed access tokens then enforce groups per operation', async () => {
  const env = {
      DEPLOYMENT_ENV: 'aws',
      DEPLOYMENT_REGION: 'eu-west-1',
      COGNITO_POOL_ID: 'eu-west-1_UnitPool',
      COGNITO_CLIENT_ID: 'unitpublicclient123456',
    },
    { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
    }),
    key = {
      ...publicKey.export({ format: 'jwk' }),
      kid: 'unit',
      alg: 'RS256',
      use: 'sig',
    },
    v = createAccessVerifier(env),
    rv = resVerifier(env);
  v.cacheJwks({ keys: [key] });
  rv.cacheJwks({ keys: [key] });
  const token = (claims = {}) => {
    const enc = (v) => Buffer.from(JSON.stringify(v)).toString('base64url'),
      body =
        enc({ alg: 'RS256', kid: 'unit' }) +
        '.' +
        enc({
          iss: 'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_UnitPool',
          client_id: env.COGNITO_CLIENT_ID,
          sub: a.subject,
          token_use: 'access',
          exp: Math.floor(Date.now() / 1000) + 300,
          'cognito:groups': ['organiser'],
          ...claims,
        });
    return (
      body +
      '.' +
      sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')
    );
  };
  const f = fixture(),
    cat = catalogueApp({
      management: f.management,
      authenticate: authorizeWith(v),
    }),
    res = reservationApp({
      management: f.capacity,
      authenticate: resAuth(rv),
    }),
    base = '/api/v1/catalogue/organiser/events';
  try {
    for (const access of [
      undefined,
      'bad',
      token({ token_use: 'id', aud: env.COGNITO_CLIENT_ID }),
      token({ exp: 1 }),
      token({ client_id: 'other' }),
    ])
      assert.equal(
        (
          await cat.inject({
            url: base,
            headers: access ? { authorization: 'Bearer ' + access } : {},
          })
        ).statusCode,
        401,
      );
    for (const group of ['attendee', 'venue-staff']) {
      const headers = {
        authorization: 'Bearer ' + token({ 'cognito:groups': [group] }),
      };
      assert.equal((await cat.inject({ url: base, headers })).statusCode, 403);
      assert.equal(
        (
          await res.inject({
            url: '/api/v1/reservation/organiser/events/' + id + '/capacity',
            headers,
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (
          await res.inject({
            url: '/api/v1/reservation/reservations',
            method: 'POST',
            headers,
            payload: { organiserId: 'fake' },
          })
        ).statusCode,
        group === 'attendee' ? 400 : 403,
      );
    }
    const headers = {
      authorization:
        'Bearer ' + token({ 'cognito:groups': ['attendee', 'organiser'] }),
    };
    const created = await cat.inject({
      url: base,
      method: 'POST',
      headers,
      payload: fields,
    });
    assert.equal(created.statusCode, 200);
    assert.equal(created.headers['cache-control'], 'no-store');
    assert(created.headers['x-request-id']);
    const e = created.json().event;
    for (const method of ['GET', 'PUT'])
      assert.equal(
        (
          await cat.inject({
            url: base + '/' + e.eventId,
            method,
            headers: { authorization: 'Bearer ' + token({ sub: b.subject }) },
            ...(method === 'PUT'
              ? { payload: { ...fields, expectedVersion: 1 } }
              : {}),
          })
        ).statusCode,
        404,
      );
    assert.equal(
      (
        await cat.inject({
          url: base,
          method: 'POST',
          headers,
          payload: { ...fields, organiserId: 'fake' },
        })
      ).statusCode,
      400,
    );
    const c = await res.inject({
      url: '/api/v1/reservation/organiser/events/' + e.eventId + '/capacity',
      method: 'PUT',
      headers,
      payload: { totalCapacity: 5, state: 'open', expectedVersion: 0 },
    });
    assert.equal(c.statusCode, 200);
    assert(!c.body.includes(a.subject));
  } finally {
    await cat.close();
    await res.close();
  }
  const closed = catalogueApp({
    management: f.management,
    authenticate: authorizeWith(v),
  });
  try {
    assert.equal((await closed.inject(base)).statusCode, 401);
  } finally {
    await closed.close();
  }
});
