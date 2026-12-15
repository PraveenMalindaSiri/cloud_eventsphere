import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OidcClient } from 'oidc-client-ts';
import {
  publicAuth,
  authSettings,
  logoutUrl,
  isAttendee,
  finishSignIn,
} from '../../apps/web/src/lib/auth.ts';
import {
  newAttempt,
  rememberAttempt,
  pendingAttempt,
  forgetAttempt,
  confirmAttempt,
  retrieveReservation,
} from '../../apps/web/src/lib/booking.ts';
const id = '10000000-0000-4000-8000-000000000001';
test('repeated callback effects redeem an authorization response only once', async () => {
  let calls = 0;
  const user = { profile: { sub: 'synthetic-subject' } };
  const manager = {
    signinRedirectCallback: async () => {
      calls++;
      return user;
    },
  };
  const first = finishSignIn(
    manager,
    'http://localhost:5173/auth/callback?state=synthetic',
  );
  assert.equal(
    finishSignIn(
      manager,
      'http://localhost:5173/auth/callback?state=synthetic',
    ),
    first,
  );
  assert.equal(await first, user);
  assert.equal(calls, 1);
});
function storage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
    key: (i) => [...values.keys()][i] ?? null,
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
  };
}
test('OIDC code flow uses library-managed PKCE/state, exact callbacks and session storage', async () => {
  const config = publicAuth({
      VITE_DEPLOYMENT_ENV: 'aws',
      VITE_AWS_REGION: 'eu-west-1',
      VITE_COGNITO_POOL_ID: 'eu-west-1_UnitPool',
      VITE_COGNITO_CLIENT_ID: 'unitclient123456789',
      VITE_COGNITO_DOMAIN:
        'https://eventsphere-unit.auth.eu-west-1.amazoncognito.com',
    }),
    store = storage(),
    settings = authSettings(config, store);
  const client = new OidcClient(settings),
    request = await client.createSigninRequest({ nonce: crypto.randomUUID() });
  const url = new URL(request.url);
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert(Boolean(url.searchParams.get('code_challenge')));
  assert(Boolean(url.searchParams.get('state')));
  assert(Boolean(url.searchParams.get('nonce')));
  assert(store.length > 0);
  assert.equal(settings.redirect_uri, 'http://localhost:5173/auth/callback');
  assert.equal(settings.automaticSilentRenew, false);
  assert(!('client_secret' in settings));
  const logout = new URL(logoutUrl(config));
  assert.equal(logout.pathname, '/logout');
  assert.equal(logout.searchParams.get('logout_uri'), 'http://localhost:5173/');
  assert.equal(logout.searchParams.get('client_id'), config.clientId);
  assert.equal(logout.searchParams.size, 2);
  assert.equal(publicAuth({}), undefined);
  assert.equal(publicAuth({ VITE_DEPLOYMENT_ENV: 'preview' }), undefined);
  assert.throws(() => publicAuth({ VITE_DEPLOYMENT_ENV: 'local' }));
  assert.throws(() => publicAuth({ VITE_DEPLOYMENT_ENV: 'other' }));
  assert.throws(() => publicAuth({ VITE_DEPLOYMENT_ENV: 'aws' }));
  assert(
    isAttendee({ expired: false, profile: { 'cognito:groups': ['attendee'] } }),
  );
  assert(
    !isAttendee({ expired: true, profile: { 'cognito:groups': ['attendee'] } }),
  );
  assert(
    !isAttendee({
      expired: false,
      profile: { 'cognito:groups': ['organiser'] },
    }),
  );
});
test('uncertain booking survives navigation and retries the same key/body without sending identity', async (t) => {
  const store = storage(),
    attempt = newAttempt(id, 2),
    calls = [];
  rememberAttempt(store, 'subject-a', attempt);
  const recovered = pendingAttempt(store, 'subject-a', id);
  assert.deepEqual(recovered, attempt);
  assert.equal(pendingAttempt(store, 'subject-b', id), undefined);
  const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options });
    return new Response('private failure', { status: 503 });
  });
  await assert.rejects(
    confirmAttempt(recovered, 'synthetic-access', new AbortController().signal),
    (e) => e.uncertain && e.kind === 'unavailable',
  );
  assert.deepEqual(pendingAttempt(store, 'subject-a', id), attempt);
  mock.mock.restore();
  const receipt = {
    reservationId: 'res_' + 'a'.repeat(64),
    eventId: id,
    quantity: 2,
    status: 'confirmed',
    createdAt: '2026-12-02T00:00:00.000Z',
  };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options });
    return Response.json({ reservation: receipt });
  });
  assert.deepEqual(
    await confirmAttempt(
      pendingAttempt(store, 'subject-a', id),
      'synthetic-access',
      new AbortController().signal,
    ),
    receipt,
  );
  assert.equal(
    calls[0].options.headers['Idempotency-Key'],
    calls[1].options.headers['Idempotency-Key'],
  );
  assert.equal(calls[0].options.body, calls[1].options.body);
  assert.deepEqual(JSON.parse(calls[1].options.body), {
    eventId: id,
    quantity: 2,
  });
  assert(!calls[1].url.includes('synthetic-access'));
  forgetAttempt(store, 'subject-a', id);
  assert.equal(pendingAttempt(store, 'subject-a', id), undefined);
  assert.notEqual(newAttempt(id, 2).key, attempt.key);
});
test('browser auth/conflict errors are distinct; malformed success remains uncertain and lookup validates IDs', async (t) => {
  for (const [status, kind] of [
    [401, 'signin'],
    [403, 'forbidden'],
    [409, 'conflict'],
    [503, 'unavailable'],
  ]) {
    const mock = t.mock.method(
      globalThis,
      'fetch',
      async () => new Response('private', { status }),
    );
    await assert.rejects(
      confirmAttempt(
        newAttempt(id, 1),
        'synthetic-access',
        new AbortController().signal,
      ),
      (e) => e.kind === kind,
    );
    mock.mock.restore();
  }
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ reservation: { attendeeSubject: 'must-not-display' } }),
  );
  await assert.rejects(
    confirmAttempt(
      newAttempt(id, 1),
      'synthetic-access',
      new AbortController().signal,
    ),
    (e) => e.uncertain,
  );
  await assert.rejects(
    retrieveReservation(
      'invalid',
      'synthetic-access',
      new AbortController().signal,
    ),
    (e) => e.kind === 'invalid',
  );
});
