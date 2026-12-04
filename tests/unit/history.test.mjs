import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import {
  createHistoryService,
  historyCursor,
  historyInput,
  historySummary,
} from '../../services/reservation/src/history.ts';
import { buildApp } from '../../services/reservation/src/app.ts';
import {
  createAccessVerifier,
  authorizeWith,
} from '../../services/reservation/src/access.ts';
import { assertAwsConfig } from '../../scripts/aws-safety.mjs';
const subject = '11111111-1111-4111-8111-111111111111',
  other = '22222222-2222-4222-8222-222222222222';
const principal = { subject, groups: ['attendee'] },
  id = '10000000-0000-4000-8000-000000000001',
  time = '2026-12-04T00:00:00.000Z';
const row = (n = 'a') => ({
  attendeeSubject: subject,
  reservationId: 'res_' + n.repeat(64),
  createdAt: time,
  eventId: id,
  quantity: 3,
  status: 'confirmed',
});
const key = (n = 'a') => ({
  reservationId: row(n).reservationId,
  attendeeSubject: subject,
  createdAt: time,
});
const code = (value) => (error) => error.code === value;
test('history uses only the trusted partition and exact GSI Query with bounded eventual reads and safe projection', async () => {
  const calls = [];
  const service = createHistoryService(
    {
      send: async (command, options) => {
        calls.push(command);
        assert(options.abortSignal);
        return {
          Items: [
            {
              ...row(),
              fingerprint: 'private',
              publicationState: 'pending',
              email: 'private',
            },
          ],
          LastEvaluatedKey: key(),
        };
      },
    },
    'owned-reservations',
  );
  const page = await service.list(principal, {}),
    input = calls[0].input;
  assert(calls[0] instanceof QueryCommand);
  assert.equal(input.TableName, 'owned-reservations');
  assert.equal(input.IndexName, 'attendee-by-created');
  assert.deepEqual(input.ExpressionAttributeValues, { ':owner': subject });
  assert.equal(input.KeyConditionExpression, '#owner = :owner');
  assert.equal(input.Limit, 10);
  assert.equal(input.ScanIndexForward, false);
  assert.equal(input.ConsistentRead, false);
  assert.equal(Object.keys(input.ExpressionAttributeNames).length, 6);
  assert.deepEqual(Object.keys(page.items[0]).sort(), [
    'createdAt',
    'eventId',
    'quantity',
    'reservationId',
    'status',
  ]);
  assert(!JSON.stringify(page).includes(subject));
  await service.list(principal, { limit: '20', cursor: page.nextCursor });
  assert.deepEqual(calls[1].input.ExclusiveStartKey, key());
  assert.equal(calls[1].input.Limit, 20);
});
test('canonical owner/scope-bound cursors reject foreign identity, schema/version, timestamp, IDs and oversized input', () => {
  const cursor = historyCursor(key(), subject),
    decoded = JSON.parse(Buffer.from(cursor, 'base64url'));
  assert.equal(historyInput({ cursor }, subject).limit, 10);
  const encode = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  for (const value of [
    cursor + '=',
    'x'.repeat(1025),
    encode({ ...decoded, v: 2 }),
    encode({ ...decoded, scope: 'other' }),
    encode({ ...decoded, extra: true }),
    encode({ ...decoded, key: { ...decoded.key, createdAt: 'yesterday' } }),
    encode({ ...decoded, key: { ...decoded.key, reservationId: 'other' } }),
    encode({ ...decoded, key: { ...decoded.key, attendeeSubject: other } }),
    Buffer.from(JSON.stringify(decoded, null, 2)).toString('base64url'),
  ])
    assert.throws(
      () => historyInput({ cursor: value }, subject),
      code('BAD_REQUEST'),
    );
  assert.throws(() => historyInput({ cursor }, other), code('BAD_REQUEST'));
  for (const query of [
    { owner: subject },
    { attendeeSubject: subject },
    { limit: '0' },
    { limit: '21' },
    { limit: '01' },
    { limit: 10 },
    { cursor: ['a', 'b'] },
  ])
    assert.throws(() => historyInput(query, subject), code('BAD_REQUEST'));
});
test('equal timestamps paginate by the complete DynamoDB key without dropping reservation IDs', async () => {
  const seen = [];
  const service = createHistoryService(
    {
      send: async (c) => {
        seen.push(c.input);
        return c.input.ExclusiveStartKey
          ? { Items: [row('b')] }
          : { Items: [row()], LastEvaluatedKey: key() };
      },
    },
    'owned',
  );
  const first = await service.list(principal, { limit: '1' }),
    second = await service.list(principal, {
      limit: '1',
      cursor: first.nextCursor,
    });
  assert.equal(first.items[0].createdAt, second.items[0].createdAt);
  assert.notEqual(first.items[0].reservationId, second.items[0].reservationId);
  assert.equal(second.nextCursor, null);
  assert.deepEqual(seen[1].ExclusiveStartKey, key());
});
test('old valid confirmations need no outbox migration; corrupt/foreign rows and query failures fail closed', async () => {
  assert.equal(historySummary(row(), subject).quantity, 3);
  for (const bad of [
    { ...row(), attendeeSubject: other },
    { ...row(), status: 'pending' },
    { ...row(), createdAt: 'bad' },
    { ...row(), quantity: 0 },
  ])
    assert.throws(
      () => historySummary(bad, subject),
      code('DEPENDENCY_UNAVAILABLE'),
    );
  for (const send of [
    async () => {
      throw new Error('private provider details');
    },
    async () => ({ Items: [{ ...row(), attendeeSubject: other }] }),
    async () => ({
      Items: [row()],
      LastEvaluatedKey: { ...key(), attendeeSubject: other },
    }),
  ])
    await assert.rejects(
      createHistoryService({ send }, 'owned').list(principal, {}),
      code('DEPENDENCY_UNAVAILABLE'),
    );
  let queried = false;
  const service = createHistoryService(
    {
      send: async () => {
        queried = true;
        return {};
      },
    },
    'owned',
  );
  await assert.rejects(
    service.list({ subject, groups: ['organiser'] }, {}),
    code('FORBIDDEN'),
  );
  assert.equal(queried, false);
  assert.deepEqual(await service.list(principal, {}), {
    items: [],
    nextCursor: null,
  });
});
test('AWS collection GET uses actual JWT verification and rejects absent/expired/invalid/ID tokens, wrong roles and owner parameters; local route stays absent', async (t) => {
  const region = 'eu-west-1',
    pool = region + '_History',
    client = 'historyclient123456';
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const verifier = createAccessVerifier({
    DEPLOYMENT_ENV: 'aws',
    DEPLOYMENT_REGION: region,
    COGNITO_POOL_ID: pool,
    COGNITO_CLIENT_ID: client,
  });
  verifier.cacheJwks({
    keys: [
      {
        ...publicKey.export({ format: 'jwk' }),
        kid: 'history',
        alg: 'RS256',
        use: 'sig',
      },
    ],
  });
  const encode = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const token = (overrides = {}) => {
    const input =
      encode({ alg: 'RS256', kid: 'history' }) +
      '.' +
      encode({
        iss: `https://cognito-idp.${region}.amazonaws.com/${pool}`,
        client_id: client,
        token_use: 'access',
        sub: subject,
        exp: Math.floor(Date.now() / 1000) + 300,
        'cognito:groups': ['attendee'],
        ...overrides,
      });
    return (
      input +
      '.' +
      sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url')
    );
  };
  let calls = 0;
  const history = createHistoryService(
    {
      send: async () => {
        calls++;
        return { Items: [row()] };
      },
    },
    'owned',
  );
  const app = buildApp({
      mode: 'aws',
      authenticate: authorizeWith(verifier),
      history,
    }),
    local = buildApp({ history });
  t.after(async () => {
    await app.close();
    await local.close();
  });
  const url = '/api/v1/reservation/reservations';
  for (const bearer of [
    undefined,
    'bad',
    token({ exp: 1 }),
    token({ token_use: 'id', aud: client }),
    token({ client_id: 'other' }),
  ])
    assert.equal(
      (
        await app.inject({
          url,
          headers: bearer ? { authorization: 'Bearer ' + bearer } : {},
        })
      ).statusCode,
      401,
    );
  assert.equal(
    (
      await app.inject({
        url,
        headers: {
          authorization: 'Bearer ' + token({ 'cognito:groups': ['organiser'] }),
        },
      })
    ).statusCode,
    403,
  );
  for (const query of [
    '?owner=x',
    '?limit=21',
    '?cursor=bad',
    '?limit=1&limit=2',
  ])
    assert.equal(
      (
        await app.inject({
          url: url + query,
          headers: { authorization: 'Bearer ' + token() },
        })
      ).statusCode,
      400,
    );
  assert.equal(calls, 0);
  const response = await app.inject({
    url,
    headers: { authorization: 'Bearer ' + token() },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.json().items.length, 1);
  assert.equal((await local.inject({ url })).statusCode, 404);
});
test('history Terraform keeps exact index projection/owner IAM and unchanged pending-publication index', async () => {
  const names = [
      'frontend.tf',
      'main.tf',
      'outputs.tf',
      'providers.tf',
      'variables.tf',
      'versions.tf',
    ],
    files = Object.fromEntries(
      await Promise.all(
        names.map(async (n) => [n, await readFile('infra/aws/' + n, 'utf8')]),
      ),
    );
  assertAwsConfig(files);
  for (const main of [
    files['main.tf'].replace('"attendee-by-created"', '"other-history"'),
    files['main.tf'].replace(
      '["eventId", "quantity", "status"]',
      '["fingerprint"]',
    ),
    files['main.tf'].replace('/index/attendee-by-created', '/index/*'),
  ])
    assert.throws(() => assertAwsConfig({ ...files, 'main.tf': main }));
  const table = files['main.tf']
    .split('resource "aws_dynamodb_table" "reservations" {')[1]
    .split('\nresource ')[0];
  assert(table.includes('"pending-publication"'));
  assert.equal((table.match(/global_secondary_index\s*{/g) || []).length, 2);
  assert.equal(
    (files['main.tf'].match(/\/index\/attendee-by-created/g) || []).length,
    1,
  );
});
