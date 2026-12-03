import { config } from './config';

export type Weather = {
  temperatureC: number;
  weatherCode: number;
  reportedAt: string;
  locationLabel: 'Colombo demonstration location';
  provider: 'Open-Meteo';
};
export type WeatherState =
  | { status: 'loading' | 'failed' | 'unavailable' }
  | { status: 'available'; weather: Weather };
const codes = new Set([
  0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77,
  80, 81, 82, 85, 86, 95, 96, 97, 99,
]);
export function parseWeather(value: unknown, eventId: string): WeatherState {
  const v = value as {
    eventId?: unknown;
    status?: unknown;
    weather?: Weather;
  } | null;
  if (
    !v ||
    Object.keys(v).sort().join() !== 'eventId,status,weather' ||
    v.eventId !== eventId
  )
    throw new Error('Invalid weather response');
  if (v.status === 'unavailable' && v.weather === null)
    return { status: 'unavailable' };
  const w = v.weather;
  if (
    v.status !== 'available' ||
    !w ||
    Object.keys(w).sort().join() !==
      'locationLabel,provider,reportedAt,temperatureC,weatherCode' ||
    typeof w.temperatureC !== 'number' ||
    !Number.isFinite(w.temperatureC) ||
    !codes.has(w.weatherCode) ||
    w.provider !== 'Open-Meteo' ||
    w.locationLabel !== 'Colombo demonstration location' ||
    typeof w.reportedAt !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(w.reportedAt) ||
    !Number.isFinite(Date.parse(w.reportedAt)) ||
    new Date(w.reportedAt).toISOString() !== w.reportedAt
  )
    throw new Error('Invalid weather response');
  return { status: 'available', weather: w };
}
export async function fetchWeather(
  eventId: string,
  signal: AbortSignal,
): Promise<WeatherState> {
  signal.throwIfAborted();
  const response = await fetch(
    `${config.apiBaseUrl}/api/v1/catalogue/events/${encodeURIComponent(eventId)}/weather`,
    {
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      cache: 'no-store',
      redirect: 'error',
      credentials: 'omit',
    },
  );
  if (!response.ok) throw new Error('Weather unavailable');
  return parseWeather(await response.json(), eventId);
}
// Used by the effect: even a transport that resolves after abort cannot publish stale data.
export function loadWeather(
  eventId: string,
  publish: (state: WeatherState) => void,
  read = fetchWeather,
): () => void {
  const controller = new AbortController();
  publish({ status: 'loading' });
  void read(eventId, controller.signal).then(
    (value) => {
      if (!controller.signal.aborted) publish(value);
    },
    () => {
      if (!controller.signal.aborted) publish({ status: 'failed' });
    },
  );
  return () => controller.abort();
}
