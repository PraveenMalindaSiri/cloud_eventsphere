import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  entryAttempt,
  restoreEntry,
  rememberEntry,
  forgetEntry,
  validateEntry,
  entryMessage,
  EntryFailure,
} from '../../apps/web/src/lib/entry.ts';
import { isStaff } from '../../apps/web/src/lib/auth.ts';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaffEntryPanel } from '../../apps/web/src/components/StaffEntryPanel.tsx';
const event = '10000000-0000-4000-8000-000000000001',
  reservation = 'res_' + 'a'.repeat(64),
  ticket = 'tkt_11111111-1111-4111-8111-111111111111';
test('staff panel is selected only for staff and restores locked identifiers from tab session state', (t) => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  // The root tsx test loader uses classic JSX; Vite uses the automatic runtime.
  const oldReact = Object.getOwnPropertyDescriptor(globalThis, 'React');
  Object.defineProperty(globalThis, 'React', {
    configurable: true,
    value: { createElement },
  });
  const map = new Map(),
    storage = {
      getItem: (k) => map.get(k),
      setItem: (k, v) => map.set(k, v),
      removeItem: (k) => map.delete(k),
    };
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: storage,
  });
  t.after(() => {
    if (oldReact) Object.defineProperty(globalThis, 'React', oldReact);
    else delete globalThis.React;
    if (old) Object.defineProperty(globalThis, 'sessionStorage', old);
    else delete globalThis.sessionStorage;
  });
  const session = {
    enabled: true,
    user: {
      expired: false,
      profile: {
        iss: 'unit-issuer',
        aud: 'unit-client',
        sub: 'unit-staff',
        'cognito:groups': ['venue-staff'],
      },
    },
  };
  const a = entryAttempt(event, reservation, ticket);
  rememberEntry(
    storage,
    JSON.stringify(['unit-issuer', 'unit-client', 'unit-staff']),
    a,
  );
  const html = renderToStaticMarkup(
    createElement(StaffEntryPanel, { session }),
  );
  assert(html.includes('Staff ticket entry'));
  assert(html.includes('Retry same entry operation'));
  for (const value of [event, reservation, ticket])
    assert(html.includes(`value="${value}"`));
  assert.equal((html.match(/<input[^>]*disabled=""/g) ?? []).length, 3);
  assert.match(html, /<button[^>]*disabled=""[^>]*>Scan ticket<\/button>/);
  for (const groups of [['attendee'], ['organiser'], []])
    assert.equal(
      renderToStaticMarkup(
        createElement(StaffEntryPanel, {
          session: {
            ...session,
            user: {
              ...session.user,
              profile: { ...session.user.profile, 'cognito:groups': groups },
            },
          },
        }),
      ),
      '',
    );
  assert.equal(
    renderToStaticMarkup(
      createElement(StaffEntryPanel, {
        session: { ...session, enabled: false },
      }),
    ),
    '',
  );
});
test('entry pending state retains exact request/key across navigation and re-sign-in, isolated by session identity', () => {
  const map = new Map(),
    storage = {
      getItem: (k) => map.get(k),
      setItem: (k, v) => map.set(k, v),
      removeItem: (k) => map.delete(k),
    };
  const a = entryAttempt(event, reservation, ticket);
  rememberEntry(storage, 'issuer/client/staff-A', a);
  assert.deepEqual(restoreEntry(storage, 'issuer/client/staff-A'), a);
  assert.equal(restoreEntry(storage, 'issuer/client/staff-B'), undefined);
  forgetEntry(storage, 'issuer/client/staff-A');
  assert.equal(restoreEntry(storage, 'issuer/client/staff-A'), undefined);
  assert.notEqual(entryAttempt(event, reservation, ticket).key, a.key);
  for (const role of ['attendee', 'organiser'])
    assert(!isStaff({ expired: false, profile: { 'cognito:groups': [role] } }));
  assert(
    isStaff({
      expired: false,
      profile: { 'cognito:groups': ['attendee', 'venue-staff'] },
    }),
  );
});
test('entry client preserves operation on uncertain/auth responses and distinguishes replay from acceptance', async (t) => {
  const a = entryAttempt(event, reservation, ticket),
    signal = new AbortController().signal;
  for (const [status, kind, uncertain] of [
    [400, 'invalid', false],
    [404, 'invalid', false],
    [401, 'signin', true],
    [403, 'forbidden', false],
    [409, 'used', false],
    [503, 'unavailable', true],
  ]) {
    const mock = t.mock.method(
      globalThis,
      'fetch',
      async () => new Response('', { status }),
    );
    await assert.rejects(
      validateEntry(a, 'test-access', signal),
      (e) => e.kind === kind && e.uncertain === uncertain,
    );
    mock.mock.restore();
  }
  for (const replayed of [false, true]) {
    const entry = {
      eventId: event,
      reservationId: reservation,
      ticketId: ticket,
      acceptedAt: '2026-12-03T00:00:00.000Z',
      replayed,
    };
    const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
      assert(url.endsWith('/' + ticket + '/entry'));
      assert.equal(options.headers['Idempotency-Key'], a.key);
      assert.deepEqual(JSON.parse(options.body), { eventId: event });
      return Response.json({ entry });
    });
    assert.deepEqual(await validateEntry(a, 'test-access', signal), entry);
    mock.mock.restore();
  }
  t.mock.method(globalThis, 'fetch', async () => {
    throw Error('Timeout');
  });
  await assert.rejects(
    validateEntry(a, 'test-access', signal),
    (e) => e.uncertain && e.kind === 'unavailable',
  );
  assert(entryMessage(new EntryFailure('used')).includes('Do not admit'));
});
