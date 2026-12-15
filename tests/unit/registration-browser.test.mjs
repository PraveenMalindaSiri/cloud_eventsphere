import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OidcClient } from 'oidc-client-ts';
import { AccountHeader } from '../../apps/web/src/components/AccountControls.tsx';
import {
  authSettings,
  startSignIn,
  finishSignIn,
  accessReady,
} from '../../apps/web/src/lib/auth.ts';
import { readFile } from 'node:fs/promises';
test('Create account offers attendee or organiser in AWS mode; group-less accounts see access-not-ready without role fallback', (t) => {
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
  const html = renderToStaticMarkup(createElement(AccountHeader, { session }));
  assert(html.includes('Create account'));
  assert(html.includes('Attendee or Organiser'));
  assert(html.includes('Venue-staff accounts are created by the operator'));
  assert(!html.includes('<select') && !html.includes('type="password"'));
  assert(
    !renderToStaticMarkup(
      createElement(AccountHeader, {
        session: { ...session, enabled: false },
      }),
    ).includes('Create account'),
  );
  const user = { expired: false, profile: { 'cognito:groups': [] } },
    pending = renderToStaticMarkup(
      createElement(AccountHeader, { session: { ...session, user } }),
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
  const session = await readFile('apps/web/src/lib/useSession.ts', 'utf8');
  assert(session.includes("navigate('/register')"));
  assert(session.includes("window.location.pathname === '/register'"));
  assert(session.includes('finishSignIn(manager, window.location.href)'));
});

test('header renders account actions once, hides private identifiers and shows recognised groups independently', async (t) => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'React');
  Object.defineProperty(globalThis, 'React', {
    configurable: true,
    value: { createElement, Fragment },
  });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'React', old);
    else delete globalThis.React;
  });
  const base = {
    enabled: true,
    ready: true,
    error: false,
    user: null,
    async signIn() {},
    async register() {},
    async signOut() {},
  };
  const guest = renderToStaticMarkup(
    createElement(AccountHeader, { session: base }),
  );
  assert.equal((guest.match(/>Sign in<\/button>/g) ?? []).length, 1);
  assert.equal((guest.match(/>Create account<\/button>/g) ?? []).length, 1);
  assert(guest.indexOf('Create account') < guest.indexOf('</nav>'));
  assert(guest.indexOf('Account guidance') > guest.indexOf('</nav>'));
  const user = {
    expired: false,
    profile: {
      sub: 'synthetic-private-subject',
      email: 'synthetic-private-inbox@example.invalid',
      'cognito:groups': [
        'attendee',
        'organiser',
        'venue-staff',
        'unknown-group',
      ],
    },
  };
  const signed = renderToStaticMarkup(
    createElement(AccountHeader, { session: { ...base, user } }),
  );
  for (const label of ['Attendee', 'Organiser', 'Venue staff', 'Sign out'])
    assert(signed.includes(label));
  for (const hidden of [
    'synthetic-private-subject',
    'synthetic-private-inbox',
    'unknown-group',
    'Create account',
  ])
    assert(!signed.includes(hidden));
  const loading = renderToStaticMarkup(
    createElement(AccountHeader, { session: { ...base, ready: false } }),
  );
  assert(loading.includes('Loading account'));
  assert.equal((loading.match(/disabled=""/g) ?? []).length, 2);
  const error = renderToStaticMarkup(
    createElement(AccountHeader, { session: { ...base, error: true } }),
  );
  assert(error.includes('Sign-in is unavailable'));
  const app = await readFile('apps/web/src/App.tsx', 'utf8');
  assert.equal((app.match(/useSession\(\)/g) ?? []).length, 1);
  assert.equal((app.match(/<AccountHeader /g) ?? []).length, 1);
  assert(!app.includes('<AccountControls'));
});

test('header buttons delegate the existing session callbacks without touching pending storage', async (t) => {
  const { AccountControls } =
    await import('../../apps/web/src/components/AccountControls.tsx');
  const old = Object.getOwnPropertyDescriptor(globalThis, 'React');
  Object.defineProperty(globalThis, 'React', {
    configurable: true,
    value: { createElement, Fragment },
  });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'React', old);
    else delete globalThis.React;
  });
  const calls = [];
  const session = {
    enabled: true,
    ready: true,
    error: false,
    user: null,
    async signIn() {
      calls.push('signIn');
    },
    register() {
      calls.push('register');
      return true;
    },
    async signOut() {
      calls.push('signOut');
    },
  };
  function buttons(node) {
    if (!node || typeof node !== 'object') return [];
    const own = node.type === 'button' ? [node] : [];
    return own.concat(...[node.props?.children].flat(Infinity).map(buttons));
  }
  const onNavigate = () => calls.push('closeMenu');
  const guest = buttons(AccountControls({ session, onNavigate }));
  assert.equal(guest.length, 2);
  for (const b of guest) b.props.onClick();
  const signed = buttons(
    AccountControls({
      session: {
        ...session,
        user: { expired: false, profile: { 'cognito:groups': ['attendee'] } },
      },
      onNavigate,
    }),
  );
  assert.equal(signed.length, 1);
  signed[0].props.onClick();
  assert.deepEqual(calls, ['signIn', 'register', 'closeMenu', 'signOut']);
  const blocked = buttons(
    AccountControls({
      session: { ...session, register: () => false },
      onNavigate: () =>
        assert.fail('A blocked navigation must leave the menu open'),
    }),
  );
  blocked[1].props.onClick();
  assert.equal(
    AccountControls({ session: { ...session, enabled: false } }),
    null,
  );
});
