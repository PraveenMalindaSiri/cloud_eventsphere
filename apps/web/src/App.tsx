import { useEffect, useState } from 'react';
import { config, services } from './config';
import { fetchHealth, type HealthResult } from './health';

export default function App() {
  const [results, setResults] = useState<HealthResult[]>([]);
  const [checking, setChecking] = useState(true);
  const [checkedAt, setCheckedAt] = useState<string>();
  const [refreshCount, setRefreshCount] = useState(0);

  function refresh() {
    setChecking(true);
    setRefreshCount((count) => count + 1);
  }

  useEffect(() => {
    const current = new AbortController();
    async function checkHealth() {
      const next = await Promise.all(
        services.map(({ id }) => fetchHealth(id, current.signal)),
      );
      if (!current.signal.aborted) {
        setResults(next);
        setCheckedAt(new Date().toLocaleTimeString());
        setChecking(false);
      }
    }
    void checkHealth();
    return () => current.abort();
  }, [refreshCount]);

  return (
    <main>
      <header>
        <p className="eyebrow">
          EVENTSPHERE TICKETING · v{config.scaffoldVersion}
        </p>
        <h1>A foundation for what comes next.</h1>
        <p className="intro">
          Initial development foundation for the EventSphere distributed
          ticketing pilot.
        </p>
      </header>
      <section aria-labelledby="services-heading">
        <div className="section-title">
          <div>
            <h2 id="services-heading">Local service health</h2>
            <p>Technical diagnostics for development.</p>
          </div>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={checking}
          >
            {checking ? 'Checking…' : 'Refresh health'}
          </button>
        </div>
        <div aria-live="polite" aria-busy={checking}>
          {services.map((service, index) => {
            const result = results[index];
            return (
              <article className="service" key={service.id}>
                <div>
                  <h3>{service.name}</h3>
                  <p>{service.purpose}</p>
                  <code>/api/v1/{service.id}/health</code>
                </div>
                <div className="health">
                  <span
                    className={`status ${checking ? 'checking' : (result?.state ?? 'error')}`}
                  >
                    {checking ? 'Checking' : (result?.state ?? 'error')}
                  </span>
                  <p>{checking ? 'Waiting for response' : result?.detail}</p>
                  <p className="port">Local port {service.port}</p>
                </div>
              </article>
            );
          })}
        </div>
        <p className="timestamp">
          {checkedAt
            ? `Last checked at ${checkedAt}.`
            : 'First check in progress.'}{' '}
          Refresh manually when needed.
        </p>
      </section>
      <aside>
        <strong>Liveness only.</strong> These responses confirm that the service
        processes answer HTTP requests. Database readiness, AWS connectivity and
        ticketing business behaviour are pending.
      </aside>
      <footer>
        Local scaffold · No authentication, bookings or ticket issuance yet.
      </footer>
    </main>
  );
}
