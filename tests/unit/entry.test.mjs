import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  candidateSet,
  digest,
  publicTickets,
  ticketSet,
} from '../../services/ticketing/src/model.ts';
import { createTicketing } from '../../services/ticketing/src/domain.ts';
import { createStore } from '../../services/ticketing/src/store.ts';
import { buildApp } from '../../services/ticketing/src/app.ts';
import { authorizeWith } from '../../services/ticketing/src/access.ts';

const eventId = '10000000-0000-4000-8000-000000000001',
  reservationId = 'res_' + 'a'.repeat(64);
const staff = { subject: 'synthetic-staff', groups: ['venue-staff'] },
  owner = { subject: 'synthetic-owner', groups: ['attendee'] };
const now = '2026-12-03T00:00:00.000Z';
export function source() {
  return {
    eventId: 'ev_' + digest(['ReservationConfirmed', 1, reservationId]),
    eventType: 'ReservationConfirmed',
    schemaVersion: 1,
    occurredAt: now,
    correlationId: reservationId,
    data: {
      reservationId,
      eventId,
      quantity: 3,
      attendeeSubject: owner.subject,
    },
  };
}
function fixture() {
  let row = candidateSet(source(), new Date(now)),
    mode = '';
  const entries = new Map();
  const store = {
    async read(id) {
      return id === reservationId ? structuredClone(row) : undefined;
    },
    async insert() {
      assert.fail('Issuer must preserve existing set');
    },
    async readEntry(id) {
      return structuredClone(entries.get(id));
    },
    async accept(old, i, entry) {
      if (mode === 'failure') throw Error('Before commit');
      if (
        row.tickets[i].status === 'used' ||
        entries.has(entry.ticketId) ||
        old.sourceFingerprint !== row.sourceFingerprint ||
        old.tickets[i].ticketId !== row.tickets[i].ticketId
      )
        throw Error('Conditional conflict');
      row.tickets[i] = {
        ...row.tickets[i],
        status: 'used',
        usedAt: entry.acceptedAt,
      };
      entries.set(entry.ticketId, structuredClone(entry));
      if (mode === 'ambiguous') throw Error('Committed response lost');
    },
  };
  const service = createTicketing({ store, clock: () => new Date(now) });
  return {
    store,
    service,
    entries,
    get row() {
      return row;
    },
    set row(v) {
      row = v;
    },
    set mode(v) {
      mode = v;
    },
    accept: (
      index = 0,
      key = 'entry-key-0001',
      principal = staff,
      body = { eventId },
    ) =>
      service.entry(
        principal,
        reservationId,
        row.tickets[index].ticketId,
        body,
        key,
      ),
  };
}
test('single admission, replay receipt, fresh key/other staff/body conflicts and private DTO', async () => {
  const f = fixture(),
    result = await f.accept();
  assert.equal(result.replayed, false);
  assert.equal(f.entries.size, 1);
  assert.deepEqual(await f.accept(), { ...result, replayed: true });
  for (const args of [
    [0, 'new-key-0001'],
    [0, 'entry-key-0001', { subject: 'other-staff', groups: ['venue-staff'] }],
    [
      0,
      'entry-key-0001',
      staff,
      { eventId: '20000000-0000-4000-8000-000000000001' },
    ],
  ])
    await assert.rejects(f.accept(...args), (e) => e.code === 'ALREADY_USED');
  const own = publicTickets(await f.service.own(owner, reservationId));
  assert.equal(own.tickets[0].status, 'used');
  assert.equal(own.tickets[1].status, 'issued');
  for (const sensitive of [
    'staffSubject',
    'attendeeSubject',
    'operationDigest',
    'sourceFingerprint',
    'entry-key',
  ])
    assert(!JSON.stringify({ result, own }).includes(sensitive));
});
test('same-ticket race admits once; distinct tickets in the same set both retain transitions', async () => {
  const f = fixture(),
    results = await Promise.allSettled([
      f.accept(0, 'first-key-0001'),
      f.accept(0, 'other-key-0001'),
    ]);
  assert.equal(results.filter((v) => v.status === 'fulfilled').length, 1);
  assert.equal(f.entries.size, 1);
  const g = fixture();
  await Promise.all([g.accept(0), g.accept(1)]);
  assert.deepEqual(
    g.row.tickets.map((t) => t.status),
    ['used', 'used', 'issued'],
  );
  assert.equal(g.entries.size, 2);
});
test('lost commit response reconciles, failed transaction rolls back and contradictions never reopen', async () => {
  const f = fixture();
  f.mode = 'ambiguous';
  assert.equal((await f.accept()).replayed, true);
  assert.equal(f.entries.size, 1);
  const g = fixture(),
    before = structuredClone(g.row);
  g.mode = 'failure';
  await assert.rejects(g.accept(), (e) => e.code === 'DEPENDENCY_UNAVAILABLE');
  assert.deepEqual(g.row, before);
  assert.equal(g.entries.size, 0);
  g.mode = '';
  g.row.tickets[0] = { ...g.row.tickets[0], status: 'used', usedAt: now };
  await assert.rejects(g.accept(), (e) => e.code === 'DEPENDENCY_UNAVAILABLE');
  assert.equal(g.entries.size, 0);
  f.row.tickets[0] = {
    ticketId: f.row.tickets[0].ticketId,
    sequence: 1,
    status: 'issued',
  };
  await assert.rejects(f.accept(), (e) => e.code === 'DEPENDENCY_UNAVAILABLE');
  assert.equal(f.entries.size, 1);
  f.store.read = async () => undefined;
  await assert.rejects(f.accept(), (e) => e.code === 'DEPENDENCY_UNAVAILABLE');
});
test('legacy tickets enter explicitly; issuer redelivery after admission retains IDs, use state and ledger', async () => {
  const f = fixture();
  for (const t of f.row.tickets) delete t.status;
  ticketSet(f.row);
  assert.equal(publicTickets(f.row).tickets[0].status, 'issued');
  await f.accept();
  const before = structuredClone(f.row),
    ledger = structuredClone([...f.entries]);
  assert.deepEqual(await f.service.issue(source()), before);
  assert.deepEqual([...f.entries], ledger);
  for (const invalid of [
    { ...before.tickets[0], usedAt: undefined },
    { ...before.tickets[1], status: 'used' },
    { ...before.tickets[1], status: 'issued', usedAt: now },
  ])
    assert.throws(() =>
      ticketSet({ ...before, tickets: [invalid, ...before.tickets.slice(1)] }),
    );
});
test('HTTP staff boundary checks verified groups per route, format, mismatches and local unavailability', async () => {
  const f = fixture();
  let groups = ['venue-staff'],
    subject = staff.subject,
    verified = 0;
  const app = buildApp({
    mode: 'aws',
    service: f.service,
    authenticate: authorizeWith({
      async verify() {
        verified++;
        return { sub: subject, 'cognito:groups': groups };
      },
    }),
  });
  const base = `/api/v1/ticketing/reservations/${reservationId}/tickets`,
    url = base + '/' + f.row.tickets[0].ticketId + '/entry';
  const post = (extra = {}) =>
    app.inject({
      method: 'POST',
      url,
      headers: {
        authorization: 'Bearer a.b.c',
        'idempotency-key': 'http-key-0001',
      },
      payload: { eventId },
      ...extra,
    });
  try {
    assert.equal((await post({ headers: {} })).statusCode, 401);
    for (const group of ['attendee', 'organiser']) {
      groups = [group];
      assert.equal((await post()).statusCode, 403);
    }
    groups = ['venue-staff', 'attendee'];
    subject = owner.subject;
    assert.equal(
      (
        await app.inject({
          url: base,
          headers: { authorization: 'Bearer a.b.c' },
        })
      ).statusCode,
      200,
    );
    for (const payload of [
      { eventId, subject: 'fake' },
      { eventId: 'bad' },
      null,
    ])
      assert.equal((await post({ payload })).statusCode, 400);
    assert.equal(
      (
        await post({
          headers: { authorization: 'Bearer a.b.c', 'idempotency-key': 'tiny' },
        })
      ).statusCode,
      400,
    );
    assert.equal(
      (
        await post({
          payload: { eventId: '20000000-0000-4000-8000-000000000001' },
        })
      ).statusCode,
      404,
    );
    assert.equal(
      (
        await post({
          url: base + '/tkt_11111111-1111-4111-8111-111111111111/entry',
        })
      ).statusCode,
      404,
    );
    assert.equal(
      (await post({ url: url.replace(reservationId, 'res_' + 'b'.repeat(64)) }))
        .statusCode,
      404,
    );
    f.mode = 'failure';
    assert.equal((await post()).statusCode, 503);
    assert.equal(f.entries.size, 0);
    f.mode = '';
    const count = verified,
      accepted = await post();
    assert.equal(accepted.statusCode, 200);
    assert.equal(verified, count + 1);
    assert.equal(accepted.headers['cache-control'], 'no-store');
    assert(accepted.headers['x-request-id']);
    assert.equal(accepted.json().entry.replayed, false);
    assert.equal((await post()).json().entry.replayed, true);
    assert.equal(
      (
        await post({
          headers: {
            authorization: 'Bearer a.b.c',
            'idempotency-key': 'fresh-key-0001',
          },
        })
      ).statusCode,
      409,
    );
    groups = ['venue-staff'];
    assert.equal(
      (
        await app.inject({
          url: base,
          headers: { authorization: 'Bearer a.b.c' },
        })
      ).statusCode,
      403,
    );
  } finally {
    await app.close();
  }
  const local = buildApp({
    service: f.service,
    authenticate: async () => staff,
  });
  try {
    assert.equal(
      (await local.inject({ url, method: 'POST', payload: { eventId } }))
        .statusCode,
      404,
    );
  } finally {
    await local.close();
  }
});
test('transaction targets nested ticket fields and exact owned tables with conditional Update and Put', async () => {
  const f = fixture(),
    commands = [];
  const s = createStore(
    {
      async send(c) {
        commands.push(c);
        return {};
      },
    },
    'owned-sets',
    'owned-entries',
  );
  await s.accept(
    f.row,
    1,
    { ticketId: f.row.tickets[1].ticketId, acceptedAt: now },
    new AbortController().signal,
  );
  const actions = commands[0].input.TransactItems;
  assert.equal(actions.length, 2);
  assert.equal(actions[0].Update.TableName, 'owned-sets');
  assert.equal(actions[1].Put.TableName, 'owned-entries');
  assert(actions[0].Update.UpdateExpression.includes('tickets[1].#status'));
  assert(!actions[0].Update.UpdateExpression.includes('SET tickets ='));
  for (const expected of [
    'sourceFingerprint = :fingerprint',
    'tickets[1].ticketId = :ticket',
    ':issued',
    'attribute_not_exists(tickets[1].usedAt)',
  ])
    assert(actions[0].Update.ConditionExpression.includes(expected));
  assert.equal(
    actions[1].Put.ConditionExpression,
    'attribute_not_exists(ticketId)',
  );
});
