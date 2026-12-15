import { useEffect, useState } from 'react';
import { loadWeather, type WeatherState } from '../lib/weather';

export function WeatherView({
  state,
  retry,
}: {
  state: WeatherState;
  retry: () => void;
}) {
  return (
    <section
      className="weather-panel"
      aria-label="Current weather"
      aria-live="polite"
      aria-busy={state.status === 'loading'}
    >
      <h3>Current weather near the demo venue location</h3>
      {state.status === 'loading' ? (
        <p>Loading current weather...</p>
      ) : state.status === 'available' ? (
        <>
          <p>
            {state.weather.temperatureC} °C · WMO weather code{' '}
            {state.weather.weatherCode}
          </p>
          <p>
            {state.weather.locationLabel}. Reported{' '}
            <time dateTime={state.weather.reportedAt}>
              {state.weather.reportedAt}
            </time>{' '}
            (UTC).
          </p>
        </>
      ) : state.status === 'unavailable' ? (
        <p>No demonstration location is configured for this venue.</p>
      ) : (
        <>
          <p>
            Current weather is temporarily unavailable. You can still reserve
            and check tickets.
          </p>
          <button className="secondary" onClick={retry}>
            Retry weather
          </button>
        </>
      )}
      <p className="time-note">
        Synthetic venue mapping; this is current weather, not a forecast for the
        event date or a verified venue address.
      </p>
      <p className="time-note">
        Weather data: <a href="https://open-meteo.com/">Open-Meteo</a>,{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.
        Selected fields and time formatted for EventSphere.{' '}
        <a href="https://open-meteo.com/en/docs#weather_variable_documentation">
          Weather codes
        </a>
        .
      </p>
    </section>
  );
}
export function WeatherPanel({ eventId }: { eventId: string }) {
  const [state, setState] = useState<WeatherState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => loadWeather(eventId, setState), [eventId, attempt]);
  return (
    <WeatherView state={state} retry={() => setAttempt((value) => value + 1)} />
  );
}
