import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WeatherView } from '../../apps/web/src/components/WeatherPanel.tsx';
import {
  fetchWeather,
  loadWeather,
  parseWeather,
} from '../../apps/web/src/lib/weather.ts';

const id = '10000000-0000-4000-8000-000000000001';
const dto = () => ({
  eventId: id,
  status: 'available',
  weather: {
    temperatureC: 28.5,
    weatherCode: 2,
    reportedAt: '2026-12-03T00:00:00.000Z',
    locationLabel: 'Colombo demonstration location',
    provider: 'Open-Meteo',
  },
});
const tick = () => new Promise((r) => setImmediate(r));

test('frontend exact DTO rejects mismatched identity/units/code/time/extra fields', () => {
  assert.equal(parseWeather(dto(), id).status, 'available');
  assert.deepEqual(
    parseWeather({ eventId: id, status: 'unavailable', weather: null }, id),
    { status: 'unavailable' },
  );
  for (const bad of [
    { ...dto(), eventId: 'other' },
    { ...dto(), extra: true },
    { ...dto(), status: 'unavailable' },
    ...[
      ['weatherCode', 4],
      ['temperatureC', null],
      ['temperatureC', Infinity],
      ['provider', 'other'],
      ['reportedAt', 'bad'],
      ['reportedAt', '2026-02-30T00:00:00.000Z'],
      ['locationLabel', 'actual venue address'],
      ['temperatureF', 28],
    ].map(([k, v]) => ({ ...dto(), weather: { ...dto().weather, [k]: v } })),
  ])
    assert.throws(() => parseWeather(bad, id));
});

test('public weather fetch has no token/role/URL input; controlled errors are retryable', async (t) => {
  const old = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = old;
  });
  let fail = true,
    calls = 0;
  globalThis.fetch = async (url, options) => {
    calls++;
    assert.equal(url, `/api/v1/catalogue/events/${id}/weather`);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.headers, undefined);
    assert.equal(options.redirect, 'error');
    return fail ? new Response('{}', { status: 503 }) : Response.json(dto());
  };
  await assert.rejects(fetchWeather(id, new AbortController().signal));
  fail = false;
  assert.equal(
    (await fetchWeather(id, new AbortController().signal)).weather.temperatureC,
    28.5,
  );
  assert.equal(calls, 2);
});

test('effect loader covers loading, unavailable, failure/retry, abort and stale navigation results', async () => {
  const seen = [];
  let resolveOld, oldSignal;
  const stop = loadWeather(
    id,
    (s) => seen.push(s),
    (_id, signal) => {
      oldSignal = signal;
      return new Promise((r) => {
        resolveOld = r;
      });
    },
  );
  assert.deepEqual(seen, [{ status: 'loading' }]);
  stop();
  assert(oldSignal.aborted);
  const next = [];
  loadWeather(
    'new-event',
    (s) => next.push(s),
    async () => ({ status: 'unavailable' }),
  );
  resolveOld({ status: 'available', weather: dto().weather });
  await tick();
  assert.deepEqual(seen, [{ status: 'loading' }]);
  assert.deepEqual(next, [{ status: 'loading' }, { status: 'unavailable' }]);
  const retries = [];
  loadWeather(
    id,
    (s) => retries.push(s),
    async () => {
      throw Error();
    },
  );
  await tick();
  assert.equal(retries.at(-1).status, 'failed');
  loadWeather(
    id,
    (s) => retries.push(s),
    async () => parseWeather(dto(), id),
  );
  await tick();
  assert.deepEqual(
    retries.map((s) => s.status),
    ['loading', 'failed', 'loading', 'available'],
  );
});

test('weather view renders attribution, demonstration wording, units, time and independent retry', async (t) => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'React');
  Object.defineProperty(globalThis, 'React', {
    configurable: true,
    value: { createElement, Fragment },
  });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'React', old);
    else delete globalThis.React;
  });
  for (const status of ['loading', 'available', 'unavailable', 'failed']) {
    const html = renderToStaticMarkup(
      createElement(WeatherView, {
        state: status === 'available' ? parseWeather(dto(), id) : { status },
        retry() {},
      }),
    );
    assert(html.includes('Current weather near the demo venue location'));
    assert(html.includes('https://open-meteo.com/'));
    assert(html.includes('https://creativecommons.org/licenses/by/4.0/'));
    if (status === 'available') {
      assert(html.includes('28.5'));
      assert(html.includes('°C'));
      assert(html.includes('2026-12-03T00:00:00.000Z'));
    }
    if (status === 'failed') {
      assert(html.includes('Retry weather'));
      assert(html.includes('still reserve and check tickets'));
    }
    if (status === 'unavailable')
      assert(html.includes('No demonstration location'));
    if (status === 'loading') assert(html.includes('aria-busy="true"'));
  }
});
