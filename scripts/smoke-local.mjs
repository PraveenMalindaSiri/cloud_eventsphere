import { readFile } from 'node:fs/promises';

const { version } = JSON.parse(
  await readFile(new URL('../package.json', import.meta.url), 'utf8'),
);
const services = ['catalogue', 'reservation', 'ticketing'];
const results = await Promise.all(
  services.map(async (service, index) => {
    const base =
      process.env[`${service.toUpperCase()}_URL`] ??
      `http://127.0.0.1:${3001 + index}`;
    try {
      const response = await fetch(
        `${base.replace(/\/$/, '')}/api/v1/${service}/health`,
        {
          signal: AbortSignal.timeout(4000),
          cache: 'no-store',
        },
      );
      if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
      const body = await response.json();
      if (
        body.service !== service ||
        body.status !== 'ok' ||
        body.version !== version
      ) {
        throw new Error('Unexpected service identity, status or version');
      }
      console.log(`PASS ${service}: ok v${version}`);
      return true;
    } catch (error) {
      console.error(`FAIL ${service}: ${error.message}`);
      return false;
    }
  }),
);
if (results.some((result) => !result)) process.exitCode = 1;
