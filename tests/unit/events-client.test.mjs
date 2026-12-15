import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EventFailure,
  fetchEvent,
  fetchEvents,
  mergeEvents,
} from '../../apps/web/src/lib/events.ts';
const event = {
  eventId: '10000000-0000-4000-8000-000000000001',
  title: 'An event',
  description: 'A description',
  venue: 'A venue',
  startsAt: '2027-01-10T12:00:00.000Z',
};

test('event client reads server cursor pages and merging prevents duplicate cards', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ items: [event], nextCursor: 'opaque' }),
  );
  const page = await fetchEvents(undefined, new AbortController().signal);
  assert.equal(page.nextCursor, 'opaque');
  assert.deepEqual(mergeEvents([event], [event]), [event]);
});
test('event client distinguishes unavailable, invalid and missing responses without exposing bodies', async (t) => {
  for (const [response, kind] of [
    [new Response('private', { status: 503 }), 'unavailable'],
    [new Response('private malformed JSON'), 'invalid'],
    [new Response('private', { status: 404 }), 'missing'],
    [Response.json({ event: { ...event, organiserId: 'private' } }), 'invalid'],
  ]) {
    const mocked = t.mock.method(globalThis, 'fetch', async () => response);
    await assert.rejects(
      fetchEvent(event.eventId, new AbortController().signal),
      (error) =>
        error instanceof EventFailure &&
        error.kind === kind &&
        !error.message.includes('private'),
    );
    mocked.mock.restore();
  }
});
test('cancelled event fetches are distinct and never start when already stale', async (t) => {
  const mocked = t.mock.method(globalThis, 'fetch', async () =>
    Response.json(event),
  );
  await assert.rejects(
    fetchEvent(event.eventId, AbortSignal.abort()),
    (error) => error.kind === 'cancelled',
  );
  assert.equal(mocked.mock.callCount(), 0);
});

test('invalid calendar dates are rejected rather than normalised for display', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      event: { ...event, startsAt: '2027-02-30T12:00:00.000Z' },
    }),
  );
  await assert.rejects(
    fetchEvent(event.eventId, new AbortController().signal),
    (error) => error.kind === 'invalid',
  );
});
import { fetchAvailability } from '../../apps/web/src/lib/availability.ts';

test('availability validates matching public capacity, permits sold out and rejects private fields', async (t) => {
  const id = '10000000-0000-4000-8000-000000000006',
    signal = new AbortController().signal;
  const row = { eventId: id, totalCapacity: 0, remainingCapacity: 0 };
  const mock = t.mock.method(globalThis, 'fetch', async () =>
    Response.json(row),
  );
  assert.deepEqual(await fetchAvailability(id, signal), row);
  mock.mock.restore();
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ ...row, attendeeSubject: 'private' }),
  );
  await assert.rejects(
    fetchAvailability(id, signal),
    (error) => error.kind === 'invalid',
  );
});

test('availability failures and cancellation remain independent from event detail requests', async (t) => {
  const id = '10000000-0000-4000-8000-000000000001';
  const mock = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('private', { status: 503 }),
  );
  await assert.rejects(
    fetchAvailability(id, new AbortController().signal),
    (error) => error.kind === 'unavailable',
  );
  assert.equal(mock.mock.callCount(), 1);
  await assert.rejects(
    fetchAvailability(id, AbortSignal.abort()),
    (error) => error.kind === 'cancelled',
  );
  assert.equal(mock.mock.callCount(), 1);
});
