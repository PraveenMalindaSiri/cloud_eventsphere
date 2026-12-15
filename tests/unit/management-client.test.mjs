import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  managementRequest,
  managementMessage,
  ManagementFailure,
} from '../../apps/web/src/lib/organiser.ts';
import { isOrganiser } from '../../apps/web/src/lib/auth.ts';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OrganiserPanel } from '../../apps/web/src/components/OrganiserPanel.tsx';
import {
  pilotUsers,
  validatePilotPasswords,
} from '../../scripts/aws-user-input.mjs';
const id = '10000000-0000-4000-8000-000000000001',
  time = '2026-12-03T00:00:00.000Z',
  event = {
    eventId: id,
    title: 'Demo',
    description: 'Demo',
    venue: 'Demo',
    startsAt: '2027-01-20T10:00:00.000Z',
    publicationStatus: 'draft',
    version: 1,
    createdAt: time,
    updatedAt: time,
  };
test('My events workspace is selected from organiser session groups only', (t) => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'React');
  Object.defineProperty(globalThis, 'React', {
    configurable: true,
    value: { createElement },
  });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'React', old);
    else delete globalThis.React;
  });
  const session = {
    enabled: true,
    user: { expired: false, profile: { 'cognito:groups': ['organiser'] } },
  };
  const html = renderToStaticMarkup(createElement(OrganiserPanel, { session }));
  assert(html.includes('My events'));
  assert(html.includes('Refresh my events'));
  assert(html.includes('Create draft'));
  for (const group of ['attendee', 'venue-staff'])
    assert.equal(
      renderToStaticMarkup(
        createElement(OrganiserPanel, {
          session: {
            ...session,
            user: { ...session.user, profile: { 'cognito:groups': [group] } },
          },
        }),
      ),
      '',
    );
  assert.equal(
    renderToStaticMarkup(
      createElement(OrganiserPanel, {
        session: { ...session, enabled: false },
      }),
    ),
    '',
  );
});
test('organiser client retains explicit version/body and reports uncertain writes for GET reconciliation', async (t) => {
  const signal = AbortSignal.timeout(5000),
    body = { totalCapacity: 10, state: 'closed', expectedVersion: 2 };
  for (const [status, kind, uncertain] of [
    [401, 'signin', false],
    [403, 'forbidden', false],
    [404, 'missing', false],
    [409, 'conflict', false],
    [400, 'invalid', false],
    [503, 'unavailable', true],
  ]) {
    const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(
        url,
        '/api/v1/reservation/organiser/events/' + id + '/capacity',
      );
      assert.equal(options.method, 'PUT');
      assert.deepEqual(JSON.parse(options.body), body);
      assert.equal(options.headers.Authorization, 'Bearer unit-access');
      return new Response('', { status });
    });
    await assert.rejects(
      managementRequest(
        'reservation',
        '/' + id + '/capacity',
        'unit-access',
        signal,
        body,
        'PUT',
      ),
      (e) => e.kind === kind && e.uncertain === uncertain,
    );
    mock.mock.restore();
  }
  t.mock.method(globalThis, 'fetch', async () => {
    throw Error('lost response');
  });
  await assert.rejects(
    managementRequest(
      'reservation',
      '/' + id + '/capacity',
      'unit-access',
      signal,
      body,
      'PUT',
    ),
    (e) => e.uncertain,
  );
  assert(
    managementMessage(new ManagementFailure('unavailable', true)).includes(
      'Refresh and reconcile',
    ),
  );
});
test('organiser client validates safe owned pages and prevents private fields leaking into UI data', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ items: [event], nextCursor: null }),
  );
  assert.deepEqual(
    (
      await managementRequest(
        'catalogue',
        '',
        'unit',
        AbortSignal.timeout(1000),
      )
    ).items,
    [event],
  );
  mock.mock.restore();
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ event: { ...event, organiserId: 'private' } }),
  );
  await assert.rejects(
    managementRequest('catalogue', '/' + id, 'unit', AbortSignal.timeout(1000)),
    (e) => e.kind === 'unavailable',
  );
  for (const group of ['attendee', 'venue-staff'])
    assert(
      !isOrganiser({ expired: false, profile: { 'cognito:groups': [group] } }),
    );
  assert(
    isOrganiser({
      expired: false,
      profile: { 'cognito:groups': ['attendee', 'organiser'] },
    }),
  );
});
test('private future user input guard accepts exactly five named users including second organiser, without creating them', () => {
  assert.deepEqual(
    pilotUsers.map(([n]) => n),
    ['attendee-a', 'attendee-b', 'organiser', 'organiser-b', 'venue-staff'],
  );
  const input = Object.fromEntries(
    pilotUsers.map(([name]) => [name, 'Unit' + 'X'.repeat(10) + '9!']),
  );
  assert.equal(validatePilotPasswords(input), input);
  const old = { ...input };
  delete old['organiser-b'];
  assert.throws(() => validatePilotPasswords(old));
  assert.throws(() => validatePilotPasswords({ ...input, extra: 'invalid' }));
  assert.throws(() =>
    validatePilotPasswords({ ...input, 'organiser-b': 'REPLACE-this-123!' }),
  );
});
