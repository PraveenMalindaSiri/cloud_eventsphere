import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { localEndpoint, localRequest } from './localstack-client.mjs';
import { assertLocalOutputs, endpoint } from './local-deploy-safety.mjs';

export async function smokeReservation(output, viaProxy = false) {
  const owned = assertLocalOutputs(output),
    prefix = viaProxy ? '' : new URL(owned.gateway_base_url).pathname;
  async function get(path, status = 200) {
    const full = `${prefix}/api/v1/reservation/${path}`;
    const response = viaProxy
      ? await new Promise((resolve, reject) => {
          const req = http.get(
            { hostname: '127.0.0.1', port: 5173, path: full, agent: false },
            (res) => {
              const chunks = [];
              let bytes = 0;
              res.on('data', (chunk) => {
                bytes += chunk.length;
                if (bytes > 65536)
                  req.destroy(new Error('Oversized proxy response'));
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
            () => req.destroy(new Error('Proxy deadline')),
            8000,
          );
          req.on('close', () => clearTimeout(timer));
          req.on('error', reject);
        })
      : await localRequest(localEndpoint(endpoint), {
          path: full,
          rawResponse: true,
          allowBadRequest: true,
          allowNotFound: true,
          timeoutMs: 8000,
        });
    assert.equal(response.status, status);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.match(response.headers['x-request-id'], /^[a-f0-9-]{36}$/);
    const body = JSON.parse(response.body);
    if (status !== 200)
      assert.equal(body.error.requestId, response.headers['x-request-id']);
    return body;
  }
  const health = await get('health');
  assert.deepEqual(health, {
    service: 'reservation',
    status: 'ok',
    version: '0.1.0',
  });
  const fixture = JSON.parse(
    await readFile(
      new URL('../data/reservation-capacity.json', import.meta.url),
      'utf8',
    ),
  );
  for (const row of fixture) {
    const value = await get(`events/${row.eventId}/availability`);
    assert.deepEqual(Object.keys(value).sort(), [
      'eventId',
      'remainingCapacity',
      'totalCapacity',
    ]);
    assert.equal(value.eventId, row.eventId);
    assert.equal(value.totalCapacity, row.totalCapacity);
    assert(
      Number.isInteger(value.remainingCapacity) &&
        value.remainingCapacity >= 0 &&
        value.remainingCapacity <= value.totalCapacity,
    );
    if (row.totalCapacity === 0) assert.equal(value.remainingCapacity, 0);
  }
  await get('events/invalid/availability', 400);
  const missing = await get(
    'events/99999999-9999-4999-8999-999999999999/availability',
    404,
  );
  const draft = await get(
    'events/10000000-0000-4000-8000-000000000007/availability',
    404,
  );
  assert.equal(draft.error.message, missing.error.message);
  let direct = 'not run in proxy mode';
  if (!viaProxy) {
    for (const path of [
      '/api/v1/reservation/health',
      `/api/v1/reservation/events/${fixture[0].eventId}/availability`,
    ]) {
      const result = JSON.parse(
        await localRequest(localEndpoint(endpoint), {
          service: 'lambda',
          method: 'POST',
          path: `/2015-03-31/functions/${owned.reservation_lambda_name}/invocations`,
          body: JSON.stringify({
            httpMethod: 'GET',
            path,
            resource: '/api/v1/reservation/{proxy+}',
            headers: { host: 'localhost' },
            queryStringParameters: null,
            requestContext: {
              stage: 'local',
              identity: { sourceIp: '127.0.0.1' },
            },
            isBase64Encoded: false,
            body: null,
          }),
          timeoutMs: 30000,
        }),
      );
      assert.equal(result.statusCode, 200);
      const body = JSON.parse(result.body);
      if (path.endsWith('availability'))
        assert.equal(body.eventId, fixture[0].eventId);
    }
    direct = 'PASS health and real Catalogue HTTP / inventory read';
  }
  const evidence = {
    path: viaProxy
      ? 'Vite -> Reservation REST -> Lambda -> Catalogue REST and Reservation DynamoDB'
      : 'REST -> Reservation Lambda -> Catalogue REST and Reservation DynamoDB',
    fixtures: fixture.length,
    zeroAvailability: 'PASS',
    validation: '400',
    draftAndMissing: 'equivalent 404',
    privacy: 'public capacity only',
    direct,
  };
  await writeFile(
    new URL(
      viaProxy
        ? '../.local/terraform/reservation-proxy-smoke.json'
        : '../.local/terraform/reservation-smoke.json',
      import.meta.url,
    ),
    JSON.stringify(evidence, null, 2) + '\n',
  );
  console.log(JSON.stringify(evidence, null, 2));
  return evidence;
}
