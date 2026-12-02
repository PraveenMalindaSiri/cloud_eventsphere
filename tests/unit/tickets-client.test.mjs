import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchTickets } from '../../apps/web/src/tickets.ts';
import { config } from '../../apps/web/src/config.ts';
import { fetchHealth } from '../../apps/web/src/health.ts';
const id = 'res_' + 'a'.repeat(64);
test('ticket client preserves reservation identity and separates pending/auth/error/ready without leaking private fields', async (t) => {
  for (const [status, kind] of [
    [404, 'pending'],
    [401, 'signin'],
    [403, 'forbidden'],
    [503, 'unavailable'],
  ]) {
    const m = t.mock.method(
      globalThis,
      'fetch',
      async () => new Response('', { status }),
    );
    await assert.rejects(
      fetchTickets(id, 'synthetic-access', new AbortController().signal),
      (e) => e.kind === kind,
    );
    m.mock.restore();
  }
  const ticketSet = {
    reservationId: id,
    eventId: '10000000-0000-4000-8000-000000000001',
    quantity: 1,
    status: 'issued',
    issuedAt: '2026-12-02T00:00:00.000Z',
    tickets: [
      {
        ticketId: 'tkt_11111111-1111-4111-8111-111111111111',
        sequence: 1,
        status: 'issued',
      },
    ],
  };
  const m = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/v1/ticketing/reservations/' + id + '/tickets');
    assert.equal(options.headers.Authorization, 'Bearer synthetic-access');
    assert.equal(options.redirect, 'error');
    return Response.json({ ticketSet });
  });
  assert.deepEqual(
    await fetchTickets(id, 'synthetic-access', new AbortController().signal),
    ticketSet,
  );
  ticketSet.tickets[0].status = 'used';
  ticketSet.tickets[0].usedAt = '2026-12-03T00:00:00.000Z';
  const updated = await fetchTickets(
    id,
    'synthetic-access',
    new AbortController().signal,
  );
  assert.equal(updated.tickets[0].status, 'used');
  assert.equal(updated.tickets[0].usedAt, ticketSet.tickets[0].usedAt);
  delete ticketSet.tickets[0].usedAt;
  await assert.rejects(
    fetchTickets(id, 'synthetic-access', new AbortController().signal),
    (e) => e.kind === 'invalid',
  );
  m.mock.restore();
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ ticketSet: { ...ticketSet, attendeeSubject: 'private' } }),
  );
  await assert.rejects(
    fetchTickets(id, 'synthetic-access', new AbortController().signal),
    (e) => e.kind === 'invalid',
  );
});
test('explicit three-service health selection overrides legacy flags and enabled failures stay visible', async (t) => {
  const original = {
    healthServices: config.healthServices,
    catalogueOnlyHealth: config.catalogueOnlyHealth,
  };
  t.after(() => Object.assign(config, original));
  config.healthServices = 'catalogue,reservation,ticketing';
  config.catalogueOnlyHealth = true;
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('', { status: 503 }),
  );
  assert.equal(
    (await fetchHealth('ticketing', new AbortController().signal)).state,
    'error',
  );
  config.healthServices = 'catalogue,reservation';
  assert.equal(
    (await fetchHealth('ticketing', new AbortController().signal)).state,
    'disabled',
  );
  config.healthServices = 'invalid';
  await assert.rejects(
    fetchHealth('catalogue', new AbortController().signal),
    /Invalid enabled/,
  );
});
