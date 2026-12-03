import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  managementRequest,
  ownedListSuffix,
} from '../../apps/web/src/organiser.ts';
import { buildApp } from '../../services/catalogue/src/app.ts';
import { createManagement } from '../../services/catalogue/src/management.ts';
import { authorizeWith } from '../../services/catalogue/src/access.ts';
import { config } from '../../apps/web/src/config.ts';

test('frontend owned-list builder reaches real Catalogue next page and rejects another owner cursor', async (t) => {
  const owner = 'synthetic-organiser-a',
    time = '2026-12-03T00:00:00.000Z';
  const rows = [1, 2].map((i) => ({
    eventId: `10000000-0000-4000-8000-00000000000${i}`,
    title: `Page ${i}`,
    description: 'Synthetic offline page',
    venue: 'Fixture',
    startsAt: '2027-02-01T10:00:00.000Z',
    publicationStatus: 'draft',
    organiserId: owner,
    version: 1,
    createdAt: time,
    updatedAt: time,
    listingKey: `2027-02-01T10:00:00.000Z#10000000-0000-4000-8000-00000000000${i}`,
  }));
  const reads = [];
  const management = createManagement({
    store: {
      async list(subject, limit, key) {
        reads.push({ subject, limit, key });
        assert.equal(subject, owner);
        assert.equal(limit, 10);
        return {
          items: [rows[key ? 1 : 0]],
          key: key
            ? undefined
            : {
                eventId: rows[0].eventId,
                organiserId: owner,
                listingKey: rows[0].listingKey,
              },
        };
      },
      async read() {
        assert.fail();
      },
      async insert() {
        assert.fail();
      },
      async edit() {
        assert.fail();
      },
    },
    readiness: {
      async get() {
        assert.fail();
      },
    },
  });
  const app = buildApp({
    mode: 'aws',
    management,
    authenticate: authorizeWith({
      async verify(token) {
        return {
          sub: token === 'a.a.a' ? owner : 'synthetic-organiser-b',
          'cognito:groups': ['organiser'],
        };
      },
    }),
  });
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    urls.push(url);
    const r = await app.inject({
      url: url.slice(config.apiBaseUrl.length),
      method: options.method,
      headers: options.headers,
    });
    return new Response(r.body, { status: r.statusCode, headers: r.headers });
  });
  try {
    const first = await managementRequest(
      'catalogue',
      ownedListSuffix(),
      'a.a.a',
      AbortSignal.timeout(1000),
    );
    assert.equal(first.items[0].eventId, rows[0].eventId);
    assert(first.nextCursor);
    const next = await managementRequest(
      'catalogue',
      ownedListSuffix(first.nextCursor),
      'a.a.a',
      AbortSignal.timeout(1000),
    );
    assert.equal(next.items[0].eventId, rows[1].eventId);
    assert.equal(next.nextCursor, null);
    const base = config.apiBaseUrl + '/api/v1/catalogue/organiser/events';
    assert.equal(urls[0], base);
    assert.equal(
      urls[1],
      base + '?cursor=' + encodeURIComponent(first.nextCursor),
    );
    assert(!urls[1].includes('/?'));
    await assert.rejects(
      managementRequest(
        'catalogue',
        ownedListSuffix(first.nextCursor),
        'b.b.b',
        AbortSignal.timeout(1000),
      ),
      (e) => e.kind === 'invalid',
    );
    assert.equal(
      reads.length,
      2,
      'Foreign cursor fails input validation before storage',
    );
    const previous = await app.inject({
      url: '/api/v1/catalogue/organiser/events/?cursor=' + first.nextCursor,
      headers: { authorization: 'Bearer a.a.a' },
    });
    assert.equal(
      previous.statusCode,
      400,
      'Reviewer trailing-slash defect remains rejected at the server',
    );
    await assert.rejects(
      managementRequest(
        'catalogue',
        '/?cursor=' + first.nextCursor,
        'a.a.a',
        AbortSignal.timeout(1000),
      ),
      (e) => e.kind === 'invalid',
    );
  } finally {
    await app.close();
  }
});
