import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { buildApp } from '../../services/catalogue/src/app.ts';
import {
  CatalogueInputError,
  DependencyUnavailableError,
  decodeCursor,
  encodeCursor,
  listingKey,
  listInput,
  publicEvent,
} from '../../services/catalogue/src/events.ts';
import {
  createRepository,
  databaseConfig,
} from '../../services/catalogue/src/repository.ts';
import { seedFixtures } from '../../services/catalogue/src/seed.ts';

const fixtures = JSON.parse(
  await readFile(
    new URL('../../data/catalogue-events.json', import.meta.url),
    'utf8',
  ),
);
const published = fixtures
  .filter((event) => event.publicationStatus === 'published')
  .sort((a, b) => a.listingKey.localeCompare(b.listingKey));
const key = (event) => ({
  eventId: event.eventId,
  publicationStatus: 'published',
  listingKey: event.listingKey,
});

test('public reads paginate with stable ordering and omit storage/ownership fields', async () => {
  const calls = [];
  const app = buildApp({
    repository: {
      async list(limit, after) {
        calls.push({ limit, after });
        const remaining = published.filter(
          (event) => !after || event.listingKey > after.listingKey,
        );
        const page = remaining.slice(0, limit);
        return {
          items: page,
          nextCursor:
            remaining.length > limit ? encodeCursor(key(page.at(-1))) : null,
        };
      },
      async get(id) {
        return published.find((event) => event.eventId === id);
      },
    },
  });
  try {
    const seen = [];
    let cursor = null;
    do {
      const response = await app.inject(
        `/api/v1/catalogue/events?limit=2${cursor ? `&cursor=${cursor}` : ''}`,
      );
      assert.equal(response.statusCode, 200);
      const page = response.json();
      seen.push(...page.items);
      cursor = page.nextCursor;
      assert.equal(response.headers['cache-control'], 'no-store');
    } while (cursor);
    assert.deepEqual(seen, published.map(publicEvent));
    assert.equal(new Set(seen.map((event) => event.eventId)).size, 6);
    assert.equal(calls[0].limit, 2);
    assert(calls[1].after.listingKey);
    const detail = await app.inject(
      `/api/v1/catalogue/events/${published[0].eventId}`,
    );
    assert.deepEqual(detail.json(), { event: publicEvent(published[0]) });
    assert(!detail.body.includes('organiserId'));
    assert(!detail.body.includes('listingKey'));
    for (const id of [
      fixtures[6].eventId,
      '99999999-9999-4999-8999-999999999999',
    ]) {
      const response = await app.inject(`/api/v1/catalogue/events/${id}`);
      assert.equal(response.statusCode, 404);
      assert.equal(response.json().error.message, 'Event not found');
      assert.equal(
        response.json().error.requestId,
        response.headers['x-request-id'],
      );
    }
  } finally {
    await app.close();
  }
});

test('empty published catalogue is a successful page and health never reads the repository', async () => {
  let reads = 0;
  const app = buildApp({
    repository: {
      async list() {
        reads++;
        return { items: [], nextCursor: null };
      },
      async get() {
        return undefined;
      },
    },
  });
  try {
    assert.equal(
      (await app.inject('/api/v1/catalogue/health')).statusCode,
      200,
    );
    assert.equal(reads, 0);
    assert.deepEqual((await app.inject('/api/v1/catalogue/events')).json(), {
      items: [],
      nextCursor: null,
    });
  } finally {
    await app.close();
  }
});

test('invalid limits, cursor scope/shape/size and UUIDs fail before any data call', async () => {
  const app = buildApp({
    repository: () => {
      throw new Error('Repository must not be called');
    },
  });
  const badCursor = Buffer.from(
    JSON.stringify({ v: 1, scope: 'other-table', key: key(published[0]) }),
  ).toString('base64url');
  try {
    for (const query of [
      'limit=0',
      'limit=21',
      'limit=2.5',
      'limit=1e1',
      'limit=1&limit=2',
      'cursor=!',
      `cursor=${badCursor}`,
      `cursor=${'a'.repeat(1025)}`,
      'table=other',
    ]) {
      const response = await app.inject(`/api/v1/catalogue/events?${query}`);
      assert.equal(response.statusCode, 400, query);
      assert.equal(response.json().error.code, 'BAD_REQUEST');
    }
    assert.equal(
      (await app.inject('/api/v1/catalogue/events/not-a-uuid')).statusCode,
      400,
    );
    assert.throws(
      () => listingKey({ ...key(published[0]), publicationStatus: 'draft' }),
      CatalogueInputError,
    );
    assert.throws(
      () => decodeCursor(Buffer.from('null').toString('base64url')),
      CatalogueInputError,
    );
    assert.deepEqual(
      decodeCursor(encodeCursor(key(published[0]))),
      key(published[0]),
    );
    assert.equal(listInput({}).limit, 10);
  } finally {
    await app.close();
  }
});

test('DynamoDB uses bounded published-index Query and Get, retaining pagination semantics', async () => {
  const calls = [];
  const client = {
    async send(command, options) {
      calls.push({
        name: command.constructor.name,
        input: command.input,
        signal: options.abortSignal,
      });
      if (command.constructor.name === 'QueryCommand')
        return {
          Items: published.slice(0, 2),
          LastEvaluatedKey: key(published[1]),
        };
      return { Item: fixtures[6] };
    },
  };
  const repository = createRepository(client);
  const page = await repository.list(2);
  assert.deepEqual(page.items, published.slice(0, 2).map(publicEvent));
  assert.deepEqual(decodeCursor(page.nextCursor), key(published[1]));
  assert.equal(calls[0].input.IndexName, 'published-by-start');
  assert.equal(calls[0].input.Limit, 2);
  assert.equal(
    calls[0].input.ExpressionAttributeValues[':published'],
    'published',
  );
  assert.equal(calls[0].input.ScanIndexForward, true);
  assert.equal(calls[0].input.FilterExpression, undefined);
  assert.equal(await repository.get(fixtures[6].eventId), undefined);
  assert.equal(calls[1].name, 'GetCommand');
  assert.equal(calls[1].input.ConsistentRead, true);
  assert(calls.every((call) => call.signal instanceof AbortSignal));
});

test('malformed stored events and SDK failures become safe 503 while unexpected application bugs remain 500', async () => {
  for (const repository of [
    createRepository({
      async send() {
        return { Items: [{ ...published[0], startsAt: 'not-a-date' }] };
      },
    }),
    createRepository({
      async send() {
        throw new Error('private AWS credentials/table stack');
      },
    }),
  ]) {
    const app = buildApp({ repository });
    try {
      const response = await app.inject('/api/v1/catalogue/events');
      assert.equal(response.statusCode, 503);
      assert.equal(response.json().error.code, 'DEPENDENCY_UNAVAILABLE');
      assert(!response.body.includes('private'));
    } finally {
      await app.close();
    }
  }
  const app = buildApp({
    repository: {
      async list() {
        throw new Error('private bug');
      },
      async get() {
        return undefined;
      },
    },
  });
  try {
    const response = await app.inject('/api/v1/catalogue/events');
    assert.equal(response.statusCode, 500);
    assert(!response.body.includes('private'));
  } finally {
    await app.close();
  }
});

test('a stalled database read is aborted within its total deadline and returns safe 503', async () => {
  let aborted = false;
  const keepAlive = setInterval(() => {}, 1000);
  const repository = createRepository(
    {
      send(_command, { abortSignal }) {
        return new Promise((_resolve, reject) =>
          abortSignal.addEventListener(
            'abort',
            () => {
              aborted = true;
              reject(new Error('private timeout detail'));
            },
            { once: true },
          ),
        );
      },
    },
    25,
  );
  const app = buildApp({ repository });
  const started = Date.now();
  try {
    const response = await app.inject('/api/v1/catalogue/events');
    assert.equal(response.statusCode, 503);
    assert(aborted);
    assert(Date.now() - started < 1000);
    assert(!response.body.includes('private'));
  } finally {
    clearInterval(keepAlive);
    await app.close();
  }
});

test('runtime configuration rejects AWS endpoints, other tables, absent values and executor loopback', () => {
  const valid = {
    DEPLOYMENT_ENV: 'local',
    CATALOGUE_TABLE_NAME: 'eventsphere-local-catalogue-events',
    DYNAMODB_ENDPOINT: 'http://127.0.0.1:4566',
  };
  assert.equal(databaseConfig(valid).location, 'native');
  assert.equal(
    databaseConfig({
      ...valid,
      AWS_LAMBDA_FUNCTION_NAME: 'eventsphere-local-catalogue',
      DYNAMODB_ENDPOINT: 'http://localhost.localstack.cloud:4566',
    }).location,
    'lambda',
  );
  for (const env of [
    {},
    { ...valid, CATALOGUE_TABLE_NAME: 'other' },
    { ...valid, DYNAMODB_ENDPOINT: 'https://dynamodb.us-east-1.amazonaws.com' },
    { ...valid, AWS_LAMBDA_FUNCTION_NAME: 'eventsphere-local-catalogue' },
    { ...valid, DYNAMODB_ENDPOINT: 'http://user:private@localhost:4566' },
  ])
    assert.throws(() => databaseConfig(env), DependencyUnavailableError);
});

test('conditional seeding is idempotent and reports conflicts without overwriting existing contents', async () => {
  const rows = new Map();
  const client = {
    async send(command) {
      if (command.constructor.name === 'GetCommand')
        return { Item: rows.get(command.input.Key.eventId) };
      const item = command.input.Item;
      assert.equal(
        command.input.ConditionExpression,
        'attribute_not_exists(eventId)',
      );
      if (rows.has(item.eventId)) {
        const error = new Error();
        error.name = 'ConditionalCheckFailedException';
        throw error;
      }
      rows.set(item.eventId, structuredClone(item));
      return {};
    },
  };
  assert.deepEqual(await seedFixtures(client, fixtures), {
    inserted: 8,
    unchanged: 0,
    conflicts: [],
    failed: [],
  });
  const before = structuredClone([...rows]);
  assert.deepEqual(await seedFixtures(client, fixtures), {
    inserted: 0,
    unchanged: 8,
    conflicts: [],
    failed: [],
  });
  assert.deepEqual([...rows], before);
  rows.get(fixtures[0].eventId).title = 'User content to preserve';
  const result = await seedFixtures(client, fixtures);
  assert.deepEqual(result.conflicts, [fixtures[0].eventId]);
  assert.equal(result.unchanged, 7);
  assert.equal(rows.get(fixtures[0].eventId).title, 'User content to preserve');
  let writes = 0;
  await assert.rejects(
    seedFixtures(
      {
        async send() {
          writes++;
        },
      },
      [{ ...fixtures[0], startsAt: 'bad' }, ...fixtures.slice(1)],
    ),
  );
  assert.equal(writes, 0);
});

test('public catalogue does not expose unauthenticated mutation routes', async () => {
  const app = buildApp({
    repository: () => {
      throw new Error('Mutations must not access data');
    },
  });
  try {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      assert.equal(
        (
          await app.inject({
            method,
            url: '/api/v1/catalogue/events/' + fixtures[0].eventId,
            payload: { title: 'Not authorised' },
          })
        ).statusCode,
        404,
      );
    }
    assert.equal(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/catalogue/events',
          payload: {},
        })
      ).statusCode,
      404,
    );
  } finally {
    await app.close();
  }
});
