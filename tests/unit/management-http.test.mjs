import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import {
  createReadiness,
  privateBase as reservationBase,
} from '../../services/catalogue/src/private-client.ts';
import {
  createOwnerProof,
  privateBase as catalogueBase,
} from '../../services/reservation/src/private-client.ts';
const id = '10000000-0000-4000-8000-000000000001',
  time = '2026-12-03T00:00:00.000Z',
  base = 'https://unit.execute-api.eu-west-1.amazonaws.com/pilot';
const env = {
  DEPLOYMENT_ENV: 'aws',
  DEPLOYMENT_REGION: 'eu-west-1',
  RESERVATION_GATEWAY_BASE_URL: base,
  CATALOGUE_GATEWAY_BASE_URL: base,
};
const capacity = {
  eventId: id,
  totalCapacity: 10,
  remainingCapacity: 4,
  state: 'open',
  configurationVersion: 2,
  createdAt: time,
  updatedAt: time,
};
const event = {
  eventId: id,
  title: 'Demo',
  description: 'Demo',
  venue: 'Demo',
  startsAt: '2027-01-20T10:00:00.000Z',
  createdAt: time,
  updatedAt: time,
  version: 1,
  publicationStatus: 'draft',
};
async function fixture(fn, action) {
  const server = http.createServer(fn);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  let calls = 0;
  const transport = (url, options, cb) => {
    calls++;
    assert(String(url).startsWith(base + '/api/v1/'));
    assert.deepEqual(Object.keys(options.headers), ['Authorization']);
    assert.equal(options.headers.Authorization, 'Bearer synthetic.test.access');
    return http.request(
      'http://127.0.0.1:' + server.address().port + new URL(url).pathname,
      { ...options, agent: new http.Agent({ keepAlive: false, proxyEnv: {} }) },
      cb,
    );
  };
  try {
    await action(transport, () => calls);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}
test('private clients enforce regional/stage origin and fixed paths before forwarding validated bearer', async () => {
  for (const clientBase of [reservationBase, catalogueBase]) {
    assert.equal(clientBase(env), base);
    for (const value of [
      'https://evil.example/pilot',
      base + '?token=x',
      base + '#x',
      base + '/extra',
      'http://user:pass@127.0.0.1:4566/_aws/execute-api/unit/local',
      'http://localhost.localstack.cloud:4566/_aws/execute-api/unit/local',
    ])
      assert.throws(() =>
        clientBase({
          ...env,
          RESERVATION_GATEWAY_BASE_URL: value,
          CATALOGUE_GATEWAY_BASE_URL: value,
        }),
      );
    const aws = {
      DEPLOYMENT_ENV: 'aws',
      DEPLOYMENT_REGION: 'eu-west-1',
      RESERVATION_GATEWAY_BASE_URL:
        'https://unit.execute-api.eu-west-1.amazonaws.com/pilot',
      CATALOGUE_GATEWAY_BASE_URL:
        'https://unit.execute-api.eu-west-1.amazonaws.com/pilot',
    };
    assert.equal(clientBase(aws), aws.CATALOGUE_GATEWAY_BASE_URL);
    assert.throws(() => clientBase({ ...aws, DEPLOYMENT_REGION: 'eu-west-2' }));
  }
  await fixture(
    (req, res) => {
      assert.equal(req.url, '/pilot/api/v1/catalogue/organiser/events/' + id);
      res.end(JSON.stringify({ event }));
    },
    async (transport, count) => {
      assert.deepEqual(
        await createOwnerProof(env, transport).get(
          id,
          'Bearer synthetic.test.access',
          AbortSignal.timeout(3000),
        ),
        { eventId: id },
      );
      assert.equal(count(), 1);
    },
  );
  await fixture(
    (req, res) => {
      assert(
        req.url.endsWith('/reservation/organiser/events/' + id + '/capacity'),
      );
      res.end(JSON.stringify({ capacity }));
    },
    async (transport) => {
      assert.deepEqual(
        await createReadiness(env, transport).get(
          id,
          'Bearer synthetic.test.access',
          AbortSignal.timeout(3000),
        ),
        capacity,
      );
    },
  );
});
test('real fixture HTTP unavailable/redirect/malformed/oversized responses are bounded and never followed', async () => {
  for (const result of [
    { status: 302, body: '' },
    { status: 503, body: '' },
    { status: 200, body: 'bad-json' },
    {
      status: 200,
      body: JSON.stringify({
        capacity: {
          ...capacity,
          eventId: '20000000-0000-4000-8000-000000000001',
        },
      }),
    },
    {
      status: 200,
      body: JSON.stringify({
        capacity: { ...capacity, organiserId: 'private' },
      }),
    },
    { status: 200, body: 'x'.repeat(17000) },
  ])
    await fixture(
      (_req, res) => {
        res.writeHead(result.status, { Location: 'https://evil.example/' });
        res.end(result.body);
      },
      async (transport, count) => {
        await assert.rejects(
          createReadiness(env, transport).get(
            id,
            'Bearer synthetic.test.access',
            AbortSignal.timeout(3000),
          ),
          (e) => e.code === 'DEPENDENCY_UNAVAILABLE',
        );
        assert.equal(count(), 1);
      },
    );
  await fixture(
    (_req, res) => {
      res.writeHead(404);
      res.end();
    },
    async (transport) =>
      assert.equal(
        await createReadiness(env, transport).get(
          id,
          'Bearer synthetic.test.access',
          AbortSignal.timeout(3000),
        ),
        undefined,
      ),
  );
});
test('real stalled fixture HTTP aborts at the finite private dependency deadline', async () => {
  await fixture(
    () => {},
    async (transport) => {
      const start = Date.now();
      await assert.rejects(
        createOwnerProof(env, transport).get(
          id,
          'Bearer synthetic.test.access',
          AbortSignal.timeout(5000),
        ),
        (e) => e.code === 'DEPENDENCY_UNAVAILABLE',
      );
      assert(Date.now() - start < 3000);
    },
  );
});
