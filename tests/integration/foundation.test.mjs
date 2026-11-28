import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';

for (const service of ['catalogue', 'reservation', 'ticketing']) {
  test(`${service}: liveness, error envelopes and request identifiers`, async () => {
    const { version } = JSON.parse(
      await readFile(
        new URL(`../../services/${service}/package.json`, import.meta.url),
        'utf8',
      ),
    );
    const { buildApp } = await import(`../../services/${service}/src/app.ts`);
    const app = buildApp();
    app.get('/test-failure', async () => {
      throw new Error('private internal detail');
    });
    try {
      const health = await app.inject({
        method: 'GET',
        url: `/api/v1/${service}/health`,
        headers: { 'x-request-id': 'untrusted' },
      });
      assert.equal(health.statusCode, 200);
      assert.deepEqual(health.json(), {
        service,
        status: 'ok',
        version,
      });
      assert.notEqual(health.headers['x-request-id'], 'untrusted');
      assert.equal(health.headers['cache-control'], 'no-store');
      const missing = await app.inject('/missing');
      assert.equal(missing.statusCode, 404);
      assert.equal(missing.json().error.code, 'NOT_FOUND');
      assert.equal(
        missing.json().error.requestId,
        missing.headers['x-request-id'],
      );
      assert.notEqual(
        missing.headers['x-request-id'],
        health.headers['x-request-id'],
      );
      const failure = await app.inject('/test-failure');
      assert.equal(failure.statusCode, 500);
      assert.equal(failure.json().error.code, 'INTERNAL_ERROR');
      assert.equal(
        failure.json().error.requestId,
        failure.headers['x-request-id'],
      );
      assert(!failure.body.includes('private internal detail'));
    } finally {
      await app.close();
    }
  });
}
