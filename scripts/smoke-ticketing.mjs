import assert from 'node:assert/strict';
import { localEndpoint, localRequest } from './localstack-client.mjs';
import { assertLocalOutputs } from './local-deploy-safety.mjs';
export async function smokeTicketing(value) {
  const out = assertLocalOutputs(value),
    base = new URL(out.gateway_base_url),
    ep = localEndpoint('http://127.0.0.1:4566');
  for (const [suffix, status] of [
    ['health', 200],
    ['reservations/res_' + 'a'.repeat(64) + '/tickets', 404],
  ]) {
    const r = await localRequest(ep, {
      path: base.pathname + '/api/v1/ticketing/' + suffix,
      rawResponse: true,
      allowNotFound: true,
    });
    assert.equal(r.status, status);
    assert.equal(r.headers['cache-control'], 'no-store');
    assert(r.headers['x-request-id']);
    if (status === 200)
      assert.deepEqual(JSON.parse(r.body), {
        service: 'ticketing',
        status: 'ok',
        version: '0.1.0',
      });
  }
  console.log(
    'PASS deployed Ticketing health and unavailable local protected lookup',
  );
}
