import { createProvider } from '../services/catalogue/src/weather.ts';
try {
  const weather = await createProvider()();
  console.log(
    JSON.stringify({
      check: 'native-real-provider',
      status: 'available',
      weather,
    }),
  );
} catch {
  console.error(
    'Real Open-Meteo check unavailable within the 2000 ms deadline; no retry, proxy change or mock substitution.',
  );
  process.exitCode = 1;
}
