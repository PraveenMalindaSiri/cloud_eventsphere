import { DependencyUnavailableError, type PublicEvent } from './events.js';

// Exact synthetic labels, deliberately not geocoding or verified venue addresses.
const venues = new Set([
  'Harbour Hall',
  'Lantern Studio',
  'Greenway Pavilion',
  'Forum Room',
  'Observatory Theatre',
  'Foundry Courtyard',
]);
const locationLabel = 'Colombo demonstration location' as const;
const codes = new Set([
  0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77,
  80, 81, 82, 85, 86, 95, 96, 97, 99,
]);
export type Weather = {
  temperatureC: number;
  weatherCode: number;
  reportedAt: string;
  locationLabel: typeof locationLabel;
  provider: 'Open-Meteo';
};
export type WeatherResult =
  | { eventId: string; status: 'available'; weather: Weather }
  | { eventId: string; status: 'unavailable'; weather: null };

export function parseProvider(value: unknown): Weather {
  const v = value as {
    utc_offset_seconds?: unknown;
    current_units?: Record<string, unknown>;
    current?: Record<string, unknown>;
  } | null;
  const c = v?.current;
  const u = v?.current_units;
  if (
    v?.utc_offset_seconds !== 0 ||
    u?.time !== 'unixtime' ||
    u?.temperature_2m !== '\u00b0C' ||
    u?.weather_code !== 'wmo code' ||
    typeof c?.temperature_2m !== 'number' ||
    !Number.isFinite(c.temperature_2m) ||
    typeof c.weather_code !== 'number' ||
    !codes.has(c.weather_code) ||
    typeof c.time !== 'number' ||
    !Number.isSafeInteger(c.time) ||
    c.time < 0 ||
    c.time > 253402300799
  )
    throw new DependencyUnavailableError();
  return {
    temperatureC: c.temperature_2m,
    weatherCode: c.weather_code,
    reportedAt: new Date(c.time * 1000).toISOString(),
    locationLabel,
    provider: 'Open-Meteo',
  };
}

// Injection is code-only for offline fixtures; no endpoint/environment override.
export function createProvider(transport: typeof fetch = fetch) {
  return async (signal?: AbortSignal): Promise<Weather> => {
    const deadline = AbortSignal.timeout(2000);
    const bounded = signal ? AbortSignal.any([signal, deadline]) : deadline;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      bounded.throwIfAborted();
      const url = new URL('https://api.open-meteo.com/v1/forecast');
      url.search = new URLSearchParams({
        latitude: '6.9271',
        longitude: '79.8612',
        current: 'temperature_2m,weather_code',
        temperature_unit: 'celsius',
        timeformat: 'unixtime',
        timezone: 'UTC',
      }).toString();
      const response = await transport(url, {
        method: 'GET',
        headers: { accept: 'application/json' },
        redirect: 'manual',
        signal: bounded,
      });
      if (
        response.status !== 200 ||
        !/^application\/json(?:;|$)/i.test(
          response.headers.get('content-type') ?? '',
        ) ||
        Number(response.headers.get('content-length') ?? 0) > 65536 ||
        !response.body
      ) {
        await response.body?.cancel();
        throw new Error();
      }
      reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        bounded.throwIfAborted();
        if (done) break;
        size += value.byteLength;
        if (size > 65536) throw new Error();
        chunks.push(value);
      }
      return parseProvider(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    } catch {
      await reader?.cancel().catch(() => {});
      throw new DependencyUnavailableError();
    } finally {
      reader?.releaseLock();
    }
  };
}

export function createWeather({
  provider = createProvider(),
  now = Date.now,
}: {
  provider?: () => Promise<Weather>;
  now?: () => number;
} = {}) {
  // One demonstration location: at most one cached value and one in-flight call.
  let cached: { value: Weather; expires: number } | undefined;
  let pending: Promise<Weather> | undefined;
  return async (event: PublicEvent): Promise<WeatherResult> => {
    if (!venues.has(event.venue))
      return { eventId: event.eventId, status: 'unavailable', weather: null };
    if (!cached || cached.expires <= now()) {
      pending ??= provider()
        .then((value) => {
          cached = { value: { ...value }, expires: now() + 60000 };
          return value;
        })
        .finally(() => {
          pending = undefined;
        });
      await pending;
    }
    return {
      eventId: event.eventId,
      status: 'available',
      weather: { ...cached!.value },
    };
  };
}
