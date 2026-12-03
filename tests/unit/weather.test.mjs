import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { buildApp } from '../../services/catalogue/src/app.ts';
import {
  createProvider,
  createWeather,
  parseProvider,
} from '../../services/catalogue/src/weather.ts';
import {
  DependencyUnavailableError,
  publicEvent,
} from '../../services/catalogue/src/events.ts';

const fixtures = JSON.parse(
  await readFile(new URL('../../data/catalogue-events.json', import.meta.url)),
);
const event = publicEvent(fixtures[0]);
const body = () => ({
  utc_offset_seconds: 0,
  current_units: {
    time: 'unixtime',
    temperature_2m: '\u00b0C',
    weather_code: 'wmo code',
  },
  current: { time: 1796256000, temperature_2m: 28.5, weather_code: 2 },
});
const response = (value = body()) =>
  new Response(JSON.stringify(value), {
    headers: { 'content-type': 'application/json' },
  });

test('published mapped route uses own repository, canonical DTO, no caller headers/URL or unchanged DTO pollution', async (t) => {
  const calls = [];
  const weather = createWeather({
    provider: createProvider(async (url, options) => {
      calls.push([url, options]);
      return response();
    }),
  });
  const app = buildApp({
    weather,
    repository: {
      async get(id) {
        return fixtures.find(
          (e) => e.eventId === id && e.publicationStatus === 'published',
        );
      },
    },
  });
  t.after(() => app.close());
  const base = '/api/v1/catalogue/events/';
  const result = await app.inject({
    url: base + event.eventId + '/weather',
    headers: {
      authorization: 'Bearer synthetic-do-not-forward',
      'x-provider-url': 'http://127.0.0.1/',
    },
  });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.json(), {
    eventId: event.eventId,
    status: 'available',
    weather: parseProvider(body()),
  });
  assert.equal(result.json().weather.reportedAt, '2026-12-03T00:00:00.000Z');
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0].origin, 'https://api.open-meteo.com');
  assert.equal(calls[0][0].pathname, '/v1/forecast');
  assert.deepEqual(Object.fromEntries(calls[0][0].searchParams), {
    latitude: '6.9271',
    longitude: '79.8612',
    current: 'temperature_2m,weather_code',
    temperature_unit: 'celsius',
    timeformat: 'unixtime',
    timezone: 'UTC',
  });
  assert.deepEqual(calls[0][1].headers, { accept: 'application/json' });
  assert.equal(calls[0][1].redirect, 'manual');
  for (const [id, status] of [
    ['bad', 400],
    [fixtures[6].eventId, 404],
    ['99999999-9999-4999-8999-999999999999', 404],
  ])
    assert.equal((await app.inject(base + id + '/weather')).statusCode, status);
  assert.equal(
    (
      await app.inject(
        base + event.eventId + '/weather?url=https://evil.invalid',
      )
    ).statusCode,
    400,
  );
  assert.deepEqual((await app.inject(base + event.eventId)).json(), { event });
  assert.equal(calls.length, 1);
});

test('unmapped venue never calls provider; one-location cache coalesces and expires; failures recover without stale success', async () => {
  let time = 0,
    calls = 0,
    fail = false;
  const weather = createWeather({
    now: () => time,
    provider: async () => {
      calls++;
      if (fail) throw new DependencyUnavailableError();
      return parseProvider(body());
    },
  });
  for (let i = 0; i < 100; i++)
    assert.deepEqual(await weather({ ...event, venue: 'arbitrary-' + i }), {
      eventId: event.eventId,
      status: 'unavailable',
      weather: null,
    });
  assert.equal(calls, 0);
  const values = await Promise.all(
    Array.from({ length: 20 }, () => weather(event)),
  );
  assert.equal(calls, 1);
  values[0].weather.temperatureC = 100;
  assert.equal(
    (await weather({ ...event, venue: 'Lantern Studio' })).weather.temperatureC,
    28.5,
  );
  time = 60000;
  fail = true;
  await assert.rejects(weather(event), DependencyUnavailableError);
  assert.equal(calls, 2);
  fail = false;
  assert.equal((await weather(event)).status, 'available');
  assert.equal(calls, 3);
});

test('provider rejects bad JSON/schema/units/time/codes, empty/truncated and non-JSON data without leaking raw bodies', async () => {
  const invalid = [null, {}, { ...body(), utc_offset_seconds: 19800 }];
  for (const [key, value] of [
    ['temperature_2m', null],
    ['temperature_2m', '28'],
    ['weather_code', 4],
    ['time', 'now'],
    ['time', -1],
    ['time', 1.5],
    ['time', 253402300800],
  ]) {
    const b = body();
    b.current[key] = value;
    invalid.push(b);
  }
  for (const [key, value] of [
    ['time', 'iso8601'],
    ['temperature_2m', 'F'],
    ['weather_code', 'unknown'],
  ]) {
    const b = body();
    b.current_units[key] = value;
    invalid.push(b);
  }
  for (const value of invalid)
    await assert.rejects(
      createProvider(async () => response(value))(),
      DependencyUnavailableError,
    );
  for (const [text, type] of [
    ['{secret provider body', 'application/json'],
    ['', 'application/json'],
    ['<html>secret</html>', 'text/html'],
  ]) {
    await assert.rejects(
      createProvider(
        async () => new Response(text, { headers: { 'content-type': type } }),
      )(),
      (e) =>
        e instanceof DependencyUnavailableError &&
        !e.message.includes('secret'),
    );
  }
  assert.throws(
    () =>
      parseProvider({
        ...body(),
        current: { ...body().current, temperature_2m: Infinity },
      }),
    DependencyUnavailableError,
  );
  assert.equal(
    parseProvider({
      ...body(),
      current: { ...body().current, weather_code: 97 },
    }).weatherCode,
    97,
  );
});

test('real fetch transport enforces deadline, cancellation, size/status/redirect/stream failures and recovery against host fixture only', async (t) => {
  let mode = 'success',
    hits = 0;
  const sockets = new Set();
  const server = createServer((req, res) => {
    hits++;
    res.setHeader('content-type', 'application/json');
    if (mode === 'timeout') return;
    if (mode === 'truncated') {
      res.writeHead(200, { 'content-length': '500' });
      res.write('{');
      return res.destroy();
    }
    if (mode === 'oversize') return res.end(' '.repeat(65537));
    if (mode === 'chunked') {
      res.write(' '.repeat(40000));
      return res.end(' '.repeat(30000));
    }
    if (mode === 'slow-body') {
      res.write('{');
      return;
    }
    if (/^\d+$/.test(mode)) {
      res.statusCode = Number(mode);
      res.setHeader('location', 'http://127.0.0.1/should-not-follow');
      res.setHeader('retry-after', '100000');
      return res.end('secret');
    }
    res.end(JSON.stringify(body()));
  });
  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(async () => {
    for (const s of sockets) s.destroy();
    await new Promise((r) => server.close(r));
  });
  const provider = createProvider((_url, options) =>
    fetch(`http://127.0.0.1:${server.address().port}`, options),
  );
  for (const value of [
    '302',
    '429',
    '500',
    '503',
    'oversize',
    'chunked',
    'truncated',
    'timeout',
    'slow-body',
  ]) {
    mode = value;
    const start = Date.now(),
      before = hits;
    await assert.rejects(provider(), DependencyUnavailableError);
    assert(Date.now() - start < 3000, value + ' bounded');
    assert.equal(hits, before + 1, 'no retry or redirect');
  }
  mode = 'timeout';
  const c = new AbortController();
  const p = provider(c.signal);
  setTimeout(() => c.abort(), 20);
  await assert.rejects(p, DependencyUnavailableError);
  c.abort();
  await assert.rejects(provider(c.signal), DependencyUnavailableError);
  mode = 'success';
  assert.equal((await provider()).temperatureC, 28.5);
  await assert.rejects(
    createProvider(async () => {
      throw Error('secret transport failure');
    })(),
    DependencyUnavailableError,
  );
});

test('weather 503 is isolated from public details/health and protected management responses', async (t) => {
  const app = buildApp({
    mode: 'aws',
    management: {
      async list() {
        assert.fail('Unauthenticated request');
      },
    },
    repository: {
      async get() {
        return event;
      },
    },
    weather: async () => {
      throw new DependencyUnavailableError();
    },
    authenticate: async () => {
      throw Object.assign(Error(), { statusCode: 401 });
    },
  });
  t.after(() => app.close());
  const result = await app.inject(
    `/api/v1/catalogue/events/${event.eventId}/weather`,
  );
  assert.equal(result.statusCode, 503);
  assert.equal(result.json().error.code, 'DEPENDENCY_UNAVAILABLE');
  assert.equal(
    (await app.inject(`/api/v1/catalogue/events/${event.eventId}`)).statusCode,
    200,
  );
  assert.equal((await app.inject('/api/v1/catalogue/health')).statusCode, 200);
  assert.equal(
    (await app.inject('/api/v1/catalogue/organiser/events')).statusCode,
    401,
  );
});
import { createReservationService } from '../../services/reservation/src/domain.ts';
import { initialCapacity } from '../../services/reservation/src/seed.ts';
import { confirmedEvent } from '../../services/reservation/src/publication.ts';
import { parseCatalogueEvent } from '../../services/reservation/src/catalogue.ts';
import { createTicketing } from '../../services/ticketing/src/domain.ts';

test('weather failure leaves actual reservation, issuance, entry and redelivery domain journey usable (injected stores)', async (t) => {
  const now = '2026-12-03T00:00:00.000Z';
  const app = buildApp({
    repository: {
      async get() {
        return event;
      },
    },
    weather: async () => {
      throw new DependencyUnavailableError();
    },
  });
  t.after(() => app.close());
  const weatherUrl = `/api/v1/catalogue/events/${event.eventId}/weather`;
  assert.equal((await app.inject(weatherUrl)).statusCode, 503);
  const rows = new Map(),
    capacity = initialCapacity(event.eventId, 3, now);
  const reservation = createReservationService({
    clock: () => new Date(now),
    store: {
      async capacity() {
        return capacity;
      },
      async reservation(id) {
        return rows.get(id);
      },
      async confirm(row) {
        assert(capacity.remainingCapacity >= row.quantity);
        rows.set(row.reservationId, structuredClone(row));
        capacity.remainingCapacity -= row.quantity;
      },
    },
    catalogue: {
      async get(id) {
        return parseCatalogueEvent(
          (await app.inject(`/api/v1/catalogue/events/${id}`)).json(),
          id,
        );
      },
    },
  });
  const attendee = {
    subject: 'synthetic-attendee',
    role: 'attendee',
    groups: ['attendee'],
  };
  const input = {
    eventId: event.eventId,
    quantity: 2,
    idempotencyKey: 'weather-journey-001',
  };
  const row = await reservation.confirm(attendee, input);
  const sets = new Map(),
    entries = new Map();
  const tickets = createTicketing({
    clock: () => new Date(now),
    store: {
      async read(id) {
        return structuredClone(sets.get(id));
      },
      async insert(row) {
        assert(!sets.has(row.reservationId));
        sets.set(row.reservationId, structuredClone(row));
      },
      async readEntry(id) {
        return structuredClone(entries.get(id));
      },
      async accept(row, index, entry) {
        const stored = sets.get(row.reservationId);
        assert.equal(stored.tickets[index].status, 'issued');
        assert(!entries.has(entry.ticketId));
        stored.tickets[index] = {
          ...stored.tickets[index],
          status: 'used',
          usedAt: entry.acceptedAt,
        };
        entries.set(entry.ticketId, structuredClone(entry));
      },
    },
  });
  const source = confirmedEvent(row),
    issued = await tickets.issue(source);
  const args = [
    { subject: 'synthetic-staff', groups: ['venue-staff'] },
    row.reservationId,
    issued.tickets[0].ticketId,
    { eventId: event.eventId },
    'weather-entry-001',
  ];
  assert.equal((await tickets.entry(...args)).replayed, false);
  assert.equal((await tickets.entry(...args)).replayed, true);
  assert.equal(
    (await tickets.own(attendee, row.reservationId)).tickets[0].status,
    'used',
  );
  const before = await tickets.own(attendee, row.reservationId);
  assert.deepEqual(await tickets.issue(source), before);
  assert.deepEqual(await reservation.confirm(attendee, input), row);
  assert.equal(capacity.remainingCapacity, 1);
  assert.equal(entries.size, 1);
  assert.equal((await app.inject(weatherUrl)).statusCode, 503);
});
