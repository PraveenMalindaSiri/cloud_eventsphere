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
        typeof body !== 'object' ||
        body === null ||
        body.service !== service ||
        body.status !== 'ok' ||
        typeof body.version !== 'string' ||
        !/^[A-Za-z0-9][A-Za-z0-9.+_-]{0,63}$/.test(body.version)
      ) {
        throw new Error('Unexpected service identity, status or version');
      }
      console.log(`PASS ${service}: ok v${body.version}`);
      return true;
    } catch (error) {
      console.error(
        `FAIL ${service}: ${error instanceof SyntaxError ? 'Invalid JSON response' : error instanceof TypeError ? 'Could not reach the service' : error.name === 'TimeoutError' ? 'Timed out after 4 seconds' : error.message}`,
      );
      return false;
    }
  }),
);
if (results.some((result) => !result)) process.exitCode = 1;
