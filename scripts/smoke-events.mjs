import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { localEndpoint, localRequest } from './localstack-client.mjs';
import { endpoint, assertLocalOutputs } from './local-deploy-safety.mjs';

export async function smokeEvents(output, viaProxy = false) {
  const owned = assertLocalOutputs(output);
  const fixture = JSON.parse(
    await readFile(
      new URL('../data/catalogue-events.json', import.meta.url),
      'utf8',
    ),
  );
  const dto = ({ eventId, title, description, venue, startsAt }) => ({
    eventId,
    title,
    description,
    venue,
    startsAt,
  });
  const expected = fixture
    .filter((event) => event.publicationStatus === 'published')
    .sort((a, b) => a.listingKey.localeCompare(b.listingKey))
    .map(dto);
  const prefix = viaProxy ? '' : new URL(owned.gateway_base_url).pathname;
  async function get(suffix, expectedStatus = 200) {
    const path = `${prefix}/api/v1/catalogue/events${suffix}`;
    let response;
    if (viaProxy) {
      response = await new Promise((resolve, reject) => {
        const req = http.request(
          { hostname: '127.0.0.1', port: 5173, path, agent: false },
          (res) => {
            const chunks = [];
            let bytes = 0;
            res.on('data', (chunk) => {
              bytes += chunk.length;
              if (bytes > 1024 * 1024)
                req.destroy(new Error('Response too large'));
              else chunks.push(chunk);
            });
            res.on('end', () =>
              resolve({
                status: res.statusCode,
                headers: res.headers,
                body: Buffer.concat(chunks).toString('utf8'),
              }),
            );
            res.on('error', reject);
          },
        );
        const timer = setTimeout(
          () => req.destroy(new Error('Proxy timeout')),
          6000,
        );
        req.on('close', () => clearTimeout(timer));
        req.on('error', reject);
        req.end();
      });
    } else
      response = await localRequest(localEndpoint(endpoint), {
        path,
        rawResponse: true,
        allowNotFound: true,
        allowBadRequest: true,
        timeoutMs: 6000,
      });
    assert.equal(
      response.status,
      expectedStatus,
      `Unexpected event API status ${response.status}`,
    );
    assert(response.headers['x-request-id']);
    const body = JSON.parse(response.body);
    if (expectedStatus !== 200) {
      assert.equal(body.error.requestId, response.headers['x-request-id']);
      assert.equal(
        body.error.code,
        expectedStatus === 400 ? 'BAD_REQUEST' : 'NOT_FOUND',
      );
    }
    return body;
  }
  const items = [];
  let cursor = null;
  let pages = 0;
  do {
    assert(pages++ < 10, 'Pagination failed to terminate');
    const page = await get(
      `?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    assert(Array.isArray(page.items));
    assert(page.items.length <= 2);
    assert(
      page.nextCursor === null ||
        (typeof page.nextCursor === 'string' && page.nextCursor.length > 0),
    );
    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  assert.deepEqual(
    items,
    expected,
    'Published chronological catalogue/public shape differs from fixture',
  );
  assert.equal(new Set(items.map((event) => event.eventId)).size, items.length);
  const detail = await get(`/${expected[0].eventId}`);
  assert.deepEqual(detail, { event: expected[0] });
  for (const query of [
    'limit=0',
    'limit=21',
    'limit=1.5',
    'limit=no',
    'cursor=invalid!',
    `cursor=${Buffer.from('{"scope":"other"}').toString('base64url')}`,
  ])
    await get(`?${query}`, 400);
  await get('/not-a-uuid', 400);
  const missing = await get('/99999999-9999-4999-8999-999999999999', 404);
  const draft = await get(
    `/${fixture.find((event) => event.publicationStatus === 'draft').eventId}`,
    404,
  );
  assert.equal(draft.error.message, missing.error.message);
  let directLambda = 'not run (proxy mode)';
  if (!viaProxy) {
    const event = {
      httpMethod: 'GET',
      path: `/api/v1/catalogue/events/${expected[0].eventId}`,
      resource: '/api/v1/catalogue/{proxy+}',
      pathParameters: { proxy: `events/${expected[0].eventId}` },
      headers: { host: 'localhost' },
      requestContext: {
        stage: 'local',
        requestId: 'catalogue-data-smoke',
        identity: { sourceIp: '127.0.0.1' },
      },
      body: null,
      isBase64Encoded: false,
    };
    const invoked = await localRequest(localEndpoint(endpoint), {
      service: 'lambda',
      method: 'POST',
      path: `/2015-03-31/functions/${owned.lambda_name}/invocations`,
      body: JSON.stringify(event),
      contentType: 'application/json',
      rawResponse: true,
      timeoutMs: 10000,
    });
    assert.equal(invoked.headers['x-amz-function-error'], undefined);
    const result = JSON.parse(invoked.body);
    assert.equal(result.statusCode, 200);
    assert.deepEqual(JSON.parse(result.body), { event: expected[0] });
    directLambda = 'PASS persisted event detail';
  }
  const result = {
    path: viaProxy
      ? 'Vite proxy -> REST -> Lambda -> DynamoDB'
      : 'REST -> Lambda -> DynamoDB',
    published: items.length,
    pages,
    orderingAndPrivacy: 'PASS',
    detail: 'PASS',
    invalidInput: 'PASS 400',
    missingAndDraft: 'PASS equivalent 404',
    directLambda,
  };
  console.log(JSON.stringify(result, null, 2));
  return result;
}
