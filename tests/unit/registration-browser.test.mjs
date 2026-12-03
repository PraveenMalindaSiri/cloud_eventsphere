import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OidcClient } from 'oidc-client-ts';
import { AccountControls } from '../../apps/web/src/BookingPanel.tsx';
import {
  authSettings,
  startSignIn,
  finishSignIn,
  accessReady,
} from '../../apps/web/src/auth.ts';
import { readFile } from 'node:fs/promises';
test('Create account is attendee-only and AWS-only; group-less accounts see access-not-ready without role fallback', (t) => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'React');
  Object.defineProperty(globalThis, 'React', {
    configurable: true,
    value: { createElement, Fragment },
  });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'React', old);
    else delete globalThis.React;
  });
  const session = {
    enabled: true,
    user: null,
    ready: true,
    error: false,
    async register() {},
    async signIn() {},
    async signOut() {},
  };
  const html = renderToStaticMarkup(
    createElement(AccountControls, { session }),
  );
  assert(html.includes('Create account'));
  assert(html.includes('On the Cognito page, choose Sign up'));
  assert(html.includes('attendees only'));
  assert(!html.includes('<select') && !html.includes('type="password"'));
  assert.equal(
    renderToStaticMarkup(
      createElement(AccountControls, {
        session: { ...session, enabled: false },
      }),
    ),
    '',
  );
  const user = { expired: false, profile: { 'cognito:groups': [] } },
    pending = renderToStaticMarkup(
      createElement(AccountControls, { session: { ...session, user } }),
    );
  assert(pending.includes('Access is not ready'));
  assert(!accessReady(user));
  assert(!pending.includes('Create account'));
  assert(
    accessReady({ ...user, profile: { 'cognito:groups': ['organiser'] } }),
  );
});
test('registration shares library-managed PKCE/state/nonce redirect and callback path without clearing pending operations', async () => {
  const map = new Map(),
    storage = {
      get length() {
        return map.size;
      },
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => map.set(k, v),
      removeItem: (k) => map.delete(k),
      key: (i) => [...map.keys()][i] ?? null,
    };
  storage.setItem('eventsphere.pending.fixture', 'synthetic-booking-operation');
  storage.setItem(
    'eventsphere.pending-entry.fixture',
    'synthetic-entry-operation',
  );
  const settings = authSettings(
      {
        region: 'eu-west-1',
        poolId: 'eu-west-1_UnitPool',
        clientId: 'unitpublicclient123',
        domain: 'https://eventsphere-unit.auth.eu-west-1.amazoncognito.com',
      },
      storage,
    ),
    client = new OidcClient(settings);
  const requests = [];
  const adapter = {
    async signinRedirect(args) {
      const r = await client.createSigninRequest(args);
      requests.push(r);
    },
  };
  await startSignIn(adapter);
  await startSignIn(adapter);
  const [first, second] = requests.map((r) => new URL(r.url));
  for (const url of [first, second]) {
    assert.equal(url.searchParams.get('response_type'), 'code');
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    for (const k of ['state', 'nonce', 'code_challenge'])
      assert(url.searchParams.get(k));
    assert.equal(
      url.searchParams.get('redirect_uri'),
      'http://localhost:5173/auth/callback',
    );
    assert(!url.searchParams.has('screen_hint'));
  }
  for (const k of ['state', 'nonce', 'code_challenge'])
    assert.notEqual(first.searchParams.get(k), second.searchParams.get(k));
  assert.equal(
    storage.getItem('eventsphere.pending.fixture'),
    'synthetic-booking-operation',
  );
  assert.equal(
    storage.getItem('eventsphere.pending-entry.fixture'),
    'synthetic-entry-operation',
  );
  let callbacks = 0;
  const callback = {
    async signinRedirectCallback() {
      callbacks++;
      return { profile: { sub: 'synthetic' } };
    },
  };
  const url = 'http://localhost:5173/auth/callback?state=registration-fixture';
  await Promise.all([finishSignIn(callback, url), finishSignIn(callback, url)]);
  assert.equal(callbacks, 1);
  const session = await readFile('apps/web/src/useSession.ts', 'utf8');
  assert(/register:\s*signIn/.test(session));
  assert(session.includes('startSignIn(authManager(config))'));
  assert(session.includes('finishSignIn(manager, window.location.href)'));
});
