import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as React from 'react';
const { createElement } = React;
import { renderToStaticMarkup } from 'react-dom/server';
import {
  createRouter,
  returnDestination,
  callbackDestination,
} from '../../apps/web/src/lib/router.ts';
import { startSignIn } from '../../apps/web/src/lib/auth.ts';
import {
  createHistoryStore,
  fetchBookingHistory,
  historyView,
  mergeBookings,
} from '../../apps/web/src/lib/bookings.ts';
import { BookingFailure } from '../../apps/web/src/lib/booking.ts';
import { ticketUseSummary } from '../../apps/web/src/lib/tickets.ts';
import {
  organiserChanges,
  mergeOwned,
} from '../../apps/web/src/lib/organiserChanges.ts';
import { AccountHeader } from '../../apps/web/src/components/AccountControls.tsx';
import { ProtectedPage } from '../../apps/web/src/components/ProtectedPage.tsx';
import { BookingsPage } from '../../apps/web/src/pages/BookingsPage.tsx';
import { BrowsePage } from '../../apps/web/src/pages/BrowsePage.tsx';
globalThis.React = React;
const eventId = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const booking = (n = 1, e = n) => ({
  reservationId: 'res_' + n.toString(16).padStart(64, '0'),
  eventId: eventId(e),
  quantity: 3,
  status: 'confirmed',
  createdAt: '2026-12-04T00:00:00.000Z',
});
const event = (n) => ({
  eventId: eventId(n),
  title: 'Synthetic ' + n,
  description: 'Demo',
  venue: 'Demo',
  startsAt: '2027-01-20T10:00:00.000Z',
});
const session = (groups) => ({
  enabled: true,
  ready: true,
  error: false,
  user: {
    expired: false,
    access_token: 'synthetic',
    profile: { sub: 'synthetic', 'cognito:groups': groups },
  },
  signIn: async () => {},
  signOut: async () => {},
});
const flush = () => new Promise((resolve) => setImmediate(resolve));
function browser(initial = '/') {
  const listeners = new Map(),
    entries = [{ url: initial, state: null }];
  let index = 0;
  const location = {
    origin: 'https://unit.invalid',
    pathname: initial,
    href: 'https://unit.invalid' + initial,
  };
  const set = (url) => {
    const v = new URL(url, location.origin);
    location.pathname = v.pathname;
    location.href = v.href;
  };
  const history = {
    get state() {
      return entries[index].state;
    },
    replaceState(state, _, url) {
      entries[index] = { url, state };
      set(url);
    },
    pushState(state, _, url) {
      entries.splice(++index);
      entries[index] = { url, state };
      set(url);
    },
    go(delta) {
      index += delta;
      set(entries[index].url);
      listeners.get('popstate')?.();
    },
  };
  return {
    location,
    history,
    addEventListener: (n, f) => listeners.set(n, f),
    removeEventListener: (n) => listeners.delete(n),
  };
}
test('real history navigation supports direct entry, Back/Forward and replace; a dirty form can cancel push and Back', () => {
  const win = browser('/organiser'),
    router = createRouter(win);
  let changes = 0;
  router.subscribe(() => changes++);
  assert.equal(router.getSnapshot(), '/organiser');
  router.navigate('/my-bookings');
  router.navigate('/');
  win.history.go(-1);
  assert.equal(router.getSnapshot(), '/my-bookings');
  win.history.go(1);
  assert.equal(router.getSnapshot(), '/');
  const remove = router.setGuard(() => false);
  assert.equal(router.navigate('/organiser'), false);
  win.history.go(-1);
  assert.equal(router.getSnapshot(), '/');
  assert.equal(win.location.pathname, '/');
  remove();
  win.history.go(-1);
  assert.equal(router.getSnapshot(), '/my-bookings');
  router.navigate('/organiser', { replace: true });
  assert.equal(win.location.pathname, '/organiser');
  assert(changes >= 5);
  for (const path of [
    'https://evil.invalid',
    '//evil.invalid',
    '/\\evil.invalid',
  ])
    assert.equal(router.navigate(path), false);
  router.dispose();
});
test('callback return uses only library user state and exact internal allowlist; login passes nonce plus bounded state', async () => {
  for (const path of ['/', '/organiser', '/my-bookings']) {
    assert.equal(returnDestination(path), path);
    assert.equal(callbackDestination({ returnTo: path }), path);
  }
  for (const value of [
    undefined,
    null,
    '/organiser',
    { returnTo: '//evil.invalid' },
    { returnTo: '/my-bookings?owner=x' },
    { returnTo: '/auth/callback' },
    { returnTo: '/organiser', extra: true },
  ])
    assert.equal(callbackDestination(value), '/');
  let request;
  await startSignIn(
    {
      signinRedirect: async (r) => {
        request = r;
      },
    },
    '/my-bookings',
  );
  assert.deepEqual(request.state, { returnTo: '/my-bookings' });
  assert.equal(typeof request.nonce, 'string');
  assert(request.nonce.length >= 16);
});
test('header groups are independent real links and protected direct routes hide content until ready/authorised', () => {
  const render = (component, props) =>
    renderToStaticMarkup(createElement(component, props));
  const both = render(AccountHeader, {
    session: session(['attendee', 'organiser']),
    path: '/my-bookings',
  });
  assert(both.includes('href="/organiser"'));
  assert(both.includes('href="/my-bookings"'));
  assert(both.includes('aria-current="page"'));
  const menu = both.match(/aria-expanded="false" aria-controls="([^"]+)"/);
  assert(menu, 'Mobile menu exposes its collapsed state and controlled panel');
  assert(both.includes(`id="${menu[1]}" class="nav-content"`));
  assert(both.includes('class="secondary nav-toggle"'));
  const attendee = render(AccountHeader, { session: session(['attendee']) });
  assert(!attendee.includes('href="/organiser"'));
  for (const [s, expected] of [
    [{ ...session(['attendee']), ready: false }, 'Loading your session'],
    [{ ...session([]), user: null }, 'Sign in to continue'],
    [session(['organiser']), 'Attendee access required'],
    [{ ...session([]), enabled: false }, 'services unavailable'],
  ]) {
    const html = render(ProtectedPage, {
      session: s,
      role: 'attendee',
      children: 'PRIVATE',
    });
    assert(html.includes(expected));
    assert(!html.includes('PRIVATE'));
  }
  assert.equal(
    render(ProtectedPage, {
      session: session(['attendee']),
      role: 'attendee',
      children: 'PRIVATE',
    }),
    'PRIVATE',
  );
});
test('history client validates summaries/cursors, remains same-origin, sends bearer and no-store, and handles auth/errors', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/v1/reservation/reservations');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer synthetic');
    return new Response(
      JSON.stringify({ items: [booking()], nextCursor: null }),
    );
  });
  assert.equal(
    (await fetchBookingHistory('synthetic', null, new AbortController().signal))
      .items.length,
    1,
  );
  for (const data of [
    { items: [{ ...booking(), attendeeSubject: 'private' }], nextCursor: null },
    { items: [], nextCursor: '=' },
    { items: [], nextCursor: null, extra: true },
  ]) {
    mock.mock.mockImplementation(
      async () => new Response(JSON.stringify(data)),
    );
    await assert.rejects(
      fetchBookingHistory('synthetic', null, new AbortController().signal),
      (e) => e.kind === 'invalid',
    );
  }
  for (const [status, kind] of [
    [401, 'signin'],
    [403, 'forbidden'],
    [503, 'unavailable'],
  ]) {
    mock.mock.mockImplementation(async () => new Response('', { status }));
    await assert.rejects(
      fetchBookingHistory('synthetic', null, new AbortController().signal),
      (e) => e.kind === kind,
    );
  }
});
test('history is server-loaded and bounded: empty visibility, retry, load more and duplicate confirmations', async () => {
  let calls = 0;
  const pages = [
    { items: [], nextCursor: null },
    new BookingFailure('unavailable'),
    { items: [booking(1), booking(2, 1)], nextCursor: 'first' },
    { items: [booking(2, 1), booking(3)], nextCursor: null },
  ];
  const store = createHistoryStore('a', {
    history: async () => {
      calls++;
      const p = pages.shift();
      if (p instanceof Error) throw p;
      return p;
    },
    event: async (id) => ({ ...event(1), eventId: id }),
  });
  await store.start();
  assert.equal(store.getSnapshot().loaded, true);
  assert.equal(store.getSnapshot().items.length, 0);
  await store.load();
  assert.equal(store.getSnapshot().error, 'unavailable');
  await store.load();
  await store.load(true);
  assert.equal(store.getSnapshot().items.length, 3);
  assert.equal(calls, 4);
  assert.equal(store.getSnapshot().nextCursor, null);
  await store.load(true);
  assert.equal(calls, 4);
  store.stop();
  assert.equal(mergeBookings([booking(1)], [booking(1)]).length, 1);
});
test('metadata work deduplicates event IDs, caps concurrency at three and preserves missing bookings with retry', async () => {
  let active = 0,
    max = 0;
  const tasks = [];
  const requested = [];
  const store = createHistoryStore('a', {
    history: async () => ({
      items: [booking(1), booking(2), booking(3), booking(4), booking(5, 1)],
      nextCursor: null,
    }),
    event: async (id) => {
      requested.push(id);
      active++;
      max = Math.max(max, active);
      return new Promise((resolve, reject) =>
        tasks.push({
          id,
          resolve: (v) => {
            active--;
            resolve(v);
          },
          reject: () => {
            active--;
            reject(new Error('unavailable'));
          },
        }),
      );
    },
  });
  await store.start();
  assert.equal(max, 3);
  assert.equal(requested.length, 3);
  tasks.shift().reject();
  await flush();
  assert.equal(requested.length, 4);
  while (tasks.length) {
    const task = tasks.shift();
    task.resolve({ ...event(1), eventId: task.id });
  }
  await flush();
  assert.equal(store.getSnapshot().items.length, 5);
  assert.equal(store.getSnapshot().metadata[eventId(1)].failed, true);
  assert.equal(requested.filter((id) => id === eventId(1)).length, 1);
  store.retryMetadata(eventId(1));
  tasks.shift().resolve(event(1));
  await flush();
  assert.equal(
    store.getSnapshot().metadata[eventId(1)].event.title,
    'Synthetic 1',
  );
  assert.equal(max, 3);
  store.stop();
});
test('navigation/account cleanup aborts history/metadata and rejects stale results; StrictMode restart does not retain another account', async () => {
  let finish,
    signal,
    calls = 0;
  const store = createHistoryStore('old', {
    history: async (_, __, s) => {
      signal = s;
      calls++;
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
    event: async () => event(1),
  });
  const old = store.start();
  store.stop();
  assert(signal.aborted);
  finish({ items: [booking()], nextCursor: null });
  await old;
  assert.equal(store.getSnapshot().items.length, 0);
  const fresh = store.start();
  finish({ items: [], nextCursor: null });
  await fresh;
  assert.equal(calls, 2);
  assert.equal(store.getSnapshot().loaded, true);
  store.stop();
  let metaSignal, resolveMetadata;
  const meta = createHistoryStore('a', {
    history: async () => ({ items: [booking()], nextCursor: null }),
    event: async (_, s) => {
      metaSignal = s;
      return new Promise((resolve) => {
        resolveMetadata = resolve;
      });
    },
  });
  await meta.start();
  meta.stop();
  assert(metaSignal.aborted);
  resolveMetadata(event(1));
  await flush();
  assert.deepEqual(meta.getSnapshot().metadata, {});
});
test('loaded-only filters keep unknown dates visible; past and partial recorded use are separate facts', () => {
  const rows = [booking(1), booking(2), booking(3)],
    metadata = {
      [eventId(1)]: {
        event: { ...event(1), startsAt: '2020-01-01T00:00:00.000Z' },
      },
      [eventId(2)]: { event: event(2) },
    };
  const past = historyView(rows, metadata, 'past', Date.parse('2026-12-04'));
  assert.deepEqual(past.matches, [rows[0]]);
  assert.deepEqual(past.unknown, [rows[2]]);
  assert.deepEqual(
    historyView(rows, metadata, 'upcoming', Date.parse('2026-12-04')).matches,
    [rows[1]],
  );
  assert.equal(ticketUseSummary(), 'Tickets not checked');
  assert.equal(
    ticketUseSummary({
      quantity: 3,
      tickets: [{ status: 'used' }, { status: 'issued' }, { status: 'issued' }],
    }),
    '1 of 3 tickets used',
  );
  assert.equal(
    ticketUseSummary({ quantity: 1, tickets: [{ status: 'used' }] }),
    '1 of 1 tickets used',
  );
});
test('history receipts and reference lookup stay available without automatic ticket fetches; home has no organiser or lookup', (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => {
    throw new Error('Rendering must not contact cloud');
  });
  const html = renderToStaticMarkup(
    createElement(BookingsPage, {
      session: session(['attendee']),
      recent: booking(),
    }),
  );
  assert(html.includes('Tickets not checked'));
  assert(html.includes('View tickets'));
  assert(html.includes('Find by reference'));
  assert(html.includes('index catches up'));
  assert(!html.includes('0 of 3'));
  assert(!html.includes('Checking tickets'));
  const home = renderToStaticMarkup(
    createElement(BrowsePage, {
      session: session(['organiser']),
      onReceipt: () => {},
    }),
  );
  assert(!home.includes('My events'));
  assert(!home.includes('Find your reservation'));
  assert.equal(fetch.mock.callCount(), 0);
});
test('organiser dirty detection respects draft versus published metadata, capacity baselines and duplicate list updates', () => {
  const fields = {
      title: 'Demo',
      description: 'Demo',
      venue: 'Demo',
      startsAt: '2027-01-20T10:00:00.000Z',
    },
    owned = { ...fields, eventId: eventId(1), publicationStatus: 'draft' },
    capacity = { totalCapacity: 6, state: 'open' };
  assert.equal(organiserChanges(owned, capacity, fields, 6, 'open'), false);
  assert.equal(
    organiserChanges(
      owned,
      capacity,
      { ...fields, title: 'Edited' },
      6,
      'open',
    ),
    true,
  );
  assert.equal(
    organiserChanges(
      { ...owned, publicationStatus: 'published' },
      capacity,
      { ...fields, title: 'Ignored' },
      6,
      'open',
    ),
    false,
  );
  assert.equal(organiserChanges(owned, capacity, fields, 7, 'open'), true);
  assert.equal(organiserChanges(owned, capacity, fields, 6, 'closed'), true);
  assert.equal(
    organiserChanges(
      undefined,
      undefined,
      { title: '', description: '', venue: '', startsAt: '' },
      0,
      'open',
    ),
    false,
  );
  assert.equal(mergeOwned([owned], [{ ...owned, title: 'Updated' }]).length, 1);
  assert.equal(
    mergeOwned([owned], [{ ...owned, title: 'Updated' }])[0].title,
    'Updated',
  );
});
