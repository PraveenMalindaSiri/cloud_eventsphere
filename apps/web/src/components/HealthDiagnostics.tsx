import { useEffect, useState } from 'react';
import { config, services } from '../lib/config';
import { fetchHealth, isHealthEnabled, type HealthResult } from '../lib/health';

export default function HealthDiagnostics() {
  const [results, setResults] = useState<HealthResult[]>([]);
  const [checking, setChecking] = useState(true);
  const [refreshCount, setRefreshCount] = useState(0);
  useEffect(() => {
    const current = new AbortController();
    async function check() {
      const next = await Promise.all(
        services.map(({ id }) => fetchHealth(id, current.signal)),
      );
      if (!current.signal.aborted) {
        setResults(next);
        setChecking(false);
      }
    }
    void check();
    return () => current.abort();
  }, [refreshCount]);
  return (
    <details className="diagnostics">
      <summary>Development diagnostics</summary>
      <p>
        Scaffold v{config.scaffoldVersion}. Liveness only; these checks do not
        establish data readiness, business behaviour or authentication.
      </p>
      <button
        className="secondary"
        disabled={checking}
        onClick={() => {
          setChecking(true);
          setRefreshCount((count) => count + 1);
        }}
      >
        {checking ? 'Checking…' : 'Refresh health'}
      </button>
      <div aria-live="polite" aria-busy={checking}>
        {services.map((service, i) => {
          const enabled = isHealthEnabled(service.id);
          return (
            <div className="service" key={service.id}>
              <strong>{service.name}</strong>
              <span
                className={`status ${enabled ? (results[i]?.state ?? '') : 'disabled'}`}
              >
                {!enabled
                  ? 'Not enabled'
                  : checking
                    ? 'Checking'
                    : results[i]?.state}
              </span>
              <p>
                {!enabled
                  ? 'Not checked in this diagnostics mode.'
                  : checking
                    ? 'Waiting for response'
                    : results[i]?.detail}
              </p>
            </div>
          );
        })}
      </div>
    </details>
  );
}
