import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { eventTime } from '../../apps/web/src/lib/eventTime.ts';
import { OwnedEventDates } from '../../apps/web/src/components/OwnedEventDates.tsx';
import { TicketQr } from '../../apps/web/src/components/TicketCode.tsx';
import { RegistrationPage } from '../../apps/web/src/pages/RegistrationPage.tsx';
import {
  registrationClient,
  registrationMessage,
  registrationRequest,
} from '../../apps/web/src/lib/registration.ts';
import {
  encodeTicketQr,
  decodeTicketQr,
} from '../../apps/web/src/lib/ticketQr.ts';
import { createCamera } from '../../apps/web/src/lib/camera.ts';
import { createHandler } from '../../support/attendee-registration/src/handler.ts';
import { createManagement } from '../../services/catalogue/src/management.ts';
import { buildApp } from '../../services/catalogue/src/app.ts';
const identity = {
  eventId: '10000000-0000-4000-8000-000000000001',
  reservationId: 'res_' + 'a'.repeat(64),
  ticketId: 'tkt_20000000-0000-4000-8000-000000000001',
};
const config = {
  region: 'ap-south-1',
  poolId: 'ap-south-1_TestPool',
  clientId: 'syntheticpublicclient123',
  domain: 'https://synthetic.auth.ap-south-1.amazoncognito.com',
};
function react(t) {
  const old = globalThis.React;
  globalThis.React = { createElement, Fragment };
  t.after(() => {
    if (old) globalThis.React = old;
    else delete globalThis.React;
  });
}
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};
test('controlled HTTP drafts preserve independent start/creation instants on reload and render explicit timezone labels', async (t) => {
  react(t);
  const rows = new Map();
  let clock = '2026-12-07T00:00:00.000Z',
    n = 0;
  const management = createManagement({
    clock: () => new Date(clock),
    id: () => `10000000-0000-4000-8000-00000000000${++n}`,
    store: {
      async insert(r) {
        rows.set(r.eventId, structuredClone(r));
      },
      async read(id) {
        return structuredClone(rows.get(id));
      },
    },
    readiness: {
      async get() {
        assert.fail('Draft does not publish');
      },
    },
  });
  const app = buildApp({
    authenticate: async () => ({
      subject: 'synthetic-organiser',
      groups: ['organiser'],
    }),
    management,
  });
  t.after(() => app.close());
  const starts = ['2027-04-10T10:00:00.000Z', '2027-04-11T20:00:00.000Z'];
  for (const startsAt of starts) {
    const createdAt = clock;
    const body = {
      title: 'Controlled draft',
      description: 'Synthetic',
      venue: 'Demo',
      startsAt,
    };
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/catalogue/organiser/events',
      headers: { authorization: 'Bearer synthetic' },
      payload: JSON.parse(JSON.stringify(body)),
    });
    assert.equal(response.statusCode, 200);
    const event = response.json().event;
    assert.equal(event.startsAt, startsAt);
    assert.equal(event.createdAt, createdAt);
    const reopened = await app.inject({
      method: 'GET',
      url: '/api/v1/catalogue/organiser/events/' + event.eventId,
      headers: { authorization: 'Bearer synthetic' },
    });
    assert.equal(reopened.statusCode, 200);
    assert.deepEqual(reopened.json().event, event);
    const html = renderToStaticMarkup(createElement(OwnedEventDates, event));
    assert(html.includes('Event starts:'));
    assert(html.includes('Created:'));
    assert(html.includes('Exact UTC: ' + startsAt));
    assert(html.includes('Exact UTC: ' + createdAt));
    clock = '2026-12-07T03:15:00.000Z';
  }
  assert.match(
    eventTime(starts[0], 'Asia/Colombo'),
    /10 Apr 2027, 15:30 \(Asia\/Colombo\)/,
  );
  assert.match(eventTime(starts[1], 'Asia/Colombo'), /12 Apr 2027, 01:30/);
  for (const startsAt of [
    '',
    undefined,
    'invalid',
    '2027-02-30T10:00:00.000Z',
    '2020-01-01T00:00:00.000Z',
  ]) {
    const r = await app.inject({
      method: 'POST',
      url: '/api/v1/catalogue/organiser/events',
      headers: { authorization: 'Bearer synthetic' },
      payload: {
        title: 'Invalid',
        description: 'Synthetic',
        venue: 'Demo',
        startsAt,
      },
    });
    assert.equal(r.statusCode, 400);
  }
  assert.equal(eventTime(undefined), undefined);
  assert.equal(eventTime('invalid'), undefined);
  assert(
    renderToStaticMarkup(createElement(OwnedEventDates, {})).includes(
      'Time unavailable',
    ),
  );
});
test('signup grants exactly persisted allowlisted intent, fallback only for missing; reset and invalid types cannot grant', async () => {
  const calls = [],
    groups = new Set(['existing-group']);
  const handler = createHandler({
    region: config.region,
    client: {
      async send(c) {
        calls.push(c.input);
        groups.add(c.input.GroupName);
      },
    },
  });
  const event = () => ({
    version: '1',
    region: config.region,
    userPoolId: config.poolId,
    userName: 'synthetic',
    callerContext: { clientId: config.clientId },
    triggerSource: 'PostConfirmation_ConfirmSignUp',
    request: {
      userAttributes: {
        email: 'synthetic@fixture.invalid',
        email_verified: 'true',
        sub: 'synthetic-subject',
      },
      clientMetadata: { role: 'admin', account_type: 'venue-staff' },
    },
    response: {},
  });
  for (const role of ['attendee', 'organiser']) {
    const e = event();
    e.request.userAttributes['custom:account_type'] = role;
    assert.equal(await handler(e), e);
    await handler(e);
    assert.equal(calls.at(-1).GroupName, role);
  }
  await handler(event());
  assert.equal(calls.at(-1).GroupName, 'attendee');
  assert.deepEqual([...groups], ['existing-group', 'attendee', 'organiser']);
  for (const role of [
    undefined,
    null,
    '',
    'Attendee',
    'Organiser',
    'admin',
    'venue-staff',
    ['organiser'],
    { role: 'organiser' },
  ]) {
    const e = event();
    e.request.userAttributes['custom:account_type'] = role;
    const before = calls.length;
    await assert.rejects(handler(e), /Account access setup failed/);
    assert.equal(calls.length, before);
    e.triggerSource = 'PostConfirmation_ConfirmForgotPassword';
    assert.equal(await handler(e), e);
    assert.equal(calls.length, before);
  }
});
test('public signup/confirmation/resend send minimal commands and no role metadata or administrative call', async () => {
  const calls = [],
    client = registrationClient(config, {
      async send(command, options) {
        calls.push(command);
        assert(options.abortSignal instanceof AbortSignal);
        return {};
      },
    }),
    signal = new AbortController().signal;
  for (const role of ['attendee', 'organiser']) {
    await client.signup(
      'synthetic',
      'synthetic@fixture.invalid',
      'SyntheticPassword1!',
      role,
      signal,
    );
    assert.deepEqual(calls.at(-1).input, {
      ClientId: config.clientId,
      Username: 'synthetic',
      Password: 'SyntheticPassword1!',
      UserAttributes: [
        { Name: 'email', Value: 'synthetic@fixture.invalid' },
        { Name: 'custom:account_type', Value: role },
      ],
    });
  }
  for (const role of ['admin', 'venue-staff', '', null, ['organiser']])
    assert.throws(() => client.signup('u', 'e', 'p', role, signal));
  await client.confirm('synthetic', '123456', signal);
  await client.resend('synthetic', signal);
  assert.deepEqual(
    calls.map((c) => c.constructor.name),
    [
      'SignUpCommand',
      'SignUpCommand',
      'ConfirmSignUpCommand',
      'ResendConfirmationCodeCommand',
    ],
  );
  assert.deepEqual(calls[2].input, {
    ClientId: config.clientId,
    Username: 'synthetic',
    ConfirmationCode: '123456',
  });
  assert.deepEqual(calls[3].input, {
    ClientId: config.clientId,
    Username: 'synthetic',
  });
});
test('registration errors are safe useful fixed copy; stale requests cancelled without duplicate submissions', async () => {
  for (const name of [
    'UsernameExistsException',
    'InvalidPasswordException',
    'InvalidParameterException',
    'CodeMismatchException',
    'ExpiredCodeException',
    'TooManyRequestsException',
    'LimitExceededException',
    'UserLambdaValidationException',
    'UnexpectedLambdaException',
    'InvalidLambdaResponseException',
    'UserNotFoundException',
    'NotAuthorizedException',
    'NetworkError',
  ]) {
    const text = registrationMessage({
      name,
      message: 'secret@fixture.invalid token=private',
    });
    assert(!/fixture.invalid|token=private/.test(text));
    assert(text.length > 20);
  }
  assert.match(
    registrationMessage({ name: 'UnexpectedLambdaException' }),
    /may have completed/,
  );
  const work = registrationRequest(),
    wait = deferred();
  let sends = 0,
    results = 0,
    signal;
  const running = work.run(
    (s) => {
      signal = s;
      sends++;
      return wait.promise;
    },
    () => results++,
  );
  await work.run(
    async () => {
      sends++;
    },
    () => results++,
  );
  assert.equal(sends, 1);
  work.cancel();
  assert(signal.aborted);
  wait.resolve();
  await running;
  assert.equal(results, 0);
  await work.run(
    async () => {
      throw new Error('synthetic');
    },
    (e) => {
      assert(e);
      results++;
    },
  );
  assert.equal(results, 1);
});
test('registration page has two roles, recovery/secret fields and no storage/URL persistence', async (t) => {
  react(t);
  const html = renderToStaticMarkup(
    createElement(RegistrationPage, { session: { enabled: true, user: null } }),
  );
  assert.equal((html.match(/type="radio"/g) ?? []).length, 2);
  assert.match(html, /<input[^>]*checked=""[^>]*value="attendee"/);
  assert(html.includes('Confirm existing signup'));
  assert(html.includes('type="password"'));
  assert(html.includes('at least 14') || html.includes('At least 14'));
  const source = await readFile(
    'apps/web/src/pages/RegistrationPage.tsx',
    'utf8',
  );
  assert(
    !/localStorage|sessionStorage|console\.|URLSearchParams|window.location.(search|hash)/.test(
      source,
    ),
  );
  assert(source.includes('setCooldown(60)'));
  assert(source.includes("setPassword('')"));
  assert(source.includes("setCode('')"));
});
test('real QR encoder pixels round-trip with bundled decoder, deterministic identity-only payload and accessible rendering', (t) => {
  react(t);
  const text = encodeTicketQr(identity);
  assert.equal(encodeTicketQr({ ...identity }), text);
  assert(text.length <= 512);
  assert.deepEqual(decodeTicketQr(text), identity);
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' }),
    scale = 5,
    width = (modules.size + 8) * scale,
    data = new Uint8ClampedArray(width * width * 4);
  for (let y = 0; y < width; y++)
    for (let x = 0; x < width; x++) {
      const mx = Math.floor(x / scale) - 4,
        my = Math.floor(y / scale) - 4,
        dark =
          mx >= 0 &&
          my >= 0 &&
          mx < modules.size &&
          my < modules.size &&
          modules.get(my, mx),
        i = (y * width + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = dark ? 0 : 255;
      data[i + 3] = 255;
    }
  const decoded = jsQR(data, width, width);
  assert(decoded);
  assert.equal(decoded.data, text);
  assert.deepEqual(decodeTicketQr(decoded.data), identity);
  const html = renderToStaticMarkup(
    createElement(TicketQr, { value: identity, sequence: 2 }),
  );
  assert(html.includes('role="img"'));
  assert(html.includes('place 2'));
  assert(html.includes('fill="white"'));
  assert(html.includes('fill="black"'));
});
test('QR rejects malformed/hostile/extra/version/status/foreign IDs and URLs', () => {
  const good = JSON.parse(encodeTicketQr(identity));
  for (const text of [
    'https://evil.invalid',
    '<script>alert(1)</script>',
    '{',
    'x'.repeat(513),
    JSON.stringify(null),
    JSON.stringify([]),
    ...[
      { ...good, v: 2 },
      { ...good, v: '1' },
      { ...good, type: 'foreign' },
      { ...good, status: 'accepted' },
      { ...good, ticketId: 'bad' },
      { ...good, eventId: '00000000-0000-0000-0000-000000000000' },
      { ...good, reservationId: 'res_x' },
      { ...good, ticketId: undefined },
      { ...good, eventId: '<img onerror=alert(1)>' },
    ].map(JSON.stringify),
  ])
    assert.equal(decodeTicketQr(text), undefined);
});
function cameraFixture(options = {}) {
  let callback,
    stops = 0,
    attachments = 0,
    detached = 0,
    eligible = true,
    text,
    acquired = 0;
  const scans = [],
    messages = [],
    stream = {
      getTracks: () => [
        {
          stop() {
            stops++;
          },
        },
        {
          stop() {
            stops++;
          },
        },
      ],
    };
  const camera = createCamera({
    acquire: async () => {
      acquired++;
      return stream;
    },
    attach: async () => {
      attachments++;
    },
    detach() {
      detached++;
    },
    decode: async () => text,
    schedule(fn) {
      callback = fn;
      return 1;
    },
    cancel() {
      callback = undefined;
    },
    eligible: () => eligible,
    status: (m) => messages.push(m),
    scanned: (v) => scans.push(v),
    ...options,
  });
  return {
    camera,
    stream,
    scans,
    messages,
    frame: async () => {
      const fn = callback;
      callback = undefined;
      await fn?.();
      await new Promise((resolve) => setImmediate(resolve));
    },
    text(v) {
      text = v;
    },
    eligible(v) {
      eligible = v;
    },
    get counts() {
      return { stops, attachments, detached, acquired };
    },
  };
}
test('camera user-start only, strict scan fills once without network or operation keys and stops all tracks', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () =>
    assert.fail('Scanner must not POST/fetch'),
  );
  const f = cameraFixture();
  assert.equal(f.counts.acquired, 0);
  await f.camera.start();
  await f.camera.start();
  assert.equal(f.counts.acquired, 1);
  f.text('https://evil.invalid');
  await f.frame();
  assert.equal(f.scans.length, 0);
  assert(f.messages.at(-1).includes('Not an EventSphere'));
  f.text(encodeTicketQr(identity));
  await f.frame();
  await f.frame();
  assert.deepEqual(f.scans, [identity]);
  assert.equal(f.counts.stops, 2);
  assert.equal(f.messages.at(-1), 'Scanned — not yet admitted');
  assert.equal(fetch.mock.callCount(), 0);
});
test('camera cancel/dispose/role-or-pending-operation/background invalidation blocks stale decoded frames', async () => {
  for (const reason of ['cancel', 'dispose', 'ineligible']) {
    const wait = deferred(),
      f = cameraFixture({ decode: () => wait.promise });
    await f.camera.start();
    const frame = f.frame();
    if (reason === 'cancel') f.camera.stop();
    else if (reason === 'dispose') f.camera.dispose();
    else f.eligible(false);
    wait.resolve(encodeTicketQr(identity));
    await frame;
    assert.equal(f.scans.length, 0);
    if (reason === 'ineligible') f.camera.stop();
    assert.equal(f.counts.stops, 2);
  }
  const blocked = cameraFixture();
  blocked.eligible(false);
  await blocked.camera.start();
  assert.equal(blocked.counts.acquired, 0);
});
test('late permission after cancel/unmount stops immediately, never attaches; no overlapping prompts', async () => {
  for (const dispose of [false, true]) {
    const wait = deferred(),
      f = cameraFixture({ acquire: () => wait.promise });
    const start = f.camera.start();
    assert(f.camera.pending);
    if (dispose) f.camera.dispose();
    else f.camera.stop();
    await f.camera.start();
    wait.resolve(f.stream);
    await start;
    assert.equal(f.counts.attachments, 0);
    assert.equal(f.counts.stops, 2);
    assert.equal(f.scans.length, 0);
    assert.equal(f.camera.pending, false);
  }
});
test('camera denial/no-device/frame failure keeps manual fallback; browser adapter video-only and lifecycle-bound', async () => {
  for (const name of ['NotAllowedError', 'NotFoundError', 'NotReadableError']) {
    const f = cameraFixture({
      acquire: async () => {
        throw { name };
      },
    });
    await f.camera.start();
    assert.match(f.messages.at(-1), /Use manual entry/);
    assert.equal(f.counts.attachments, 0);
  }
  const f = cameraFixture({
    decode: async () => {
      throw new Error();
    },
  });
  await f.camera.start();
  await f.frame();
  assert.equal(f.counts.stops, 2);
  assert.match(f.messages.at(-1), /manual entry/);
  const source = await readFile(
    'apps/web/src/components/TicketScanner.tsx',
    'utf8',
  );
  assert(source.includes('audio: false'));
  assert(source.includes("ideal: 'environment'"));
  assert(source.includes('visibilitychange'));
  assert(source.includes('controller.dispose()'));
  assert(source.includes("import('jsqr')"));
  const staff = await readFile(
    'apps/web/src/components/StaffEntryPanel.tsx',
    'utf8',
  );
  assert(staff.includes('disabled={busy || !!attempt || restored.blocked}'));
  assert(
    staff.includes(
      'if (active.current || attempt || restored.blocked) return;',
    ),
  );
  assert(staff.includes('attempt ??'));
  assert(staff.includes('key={JSON.stringify('));
});
