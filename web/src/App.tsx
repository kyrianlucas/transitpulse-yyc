import { useEffect, useState } from 'react';
import { DATA_ATTRIBUTION, DATA_LICENCE_URL, type HealthResponse } from '@transitpulse/shared';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'loaded'; health: HealthResponse }
  | { kind: 'error'; message: string };

/**
 * Phase 0 placeholder page: proves the browser can reach the API
 * and the API can reach Postgres and Redis. The live map replaces it in Phase 4.
 */
export function App() {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      // A 503 still has a useful JSON body listing which service is down.
      .then((res) => res.json() as Promise<HealthResponse>)
      .then((health) => !cancelled && setState({ kind: 'loaded', health }))
      .catch(
        () => !cancelled && setState({ kind: 'error', message: 'Cannot reach the API server.' }),
      );
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="page">
      <h1>TransitPulse YYC</h1>
      <p className="tagline">Live Calgary Transit tracking, ghost buses and route reliability.</p>

      <section aria-label="System status" className="status">
        <h2>System status</h2>
        {state.kind === 'loading' && <p>Checking…</p>}
        {state.kind === 'error' && <p className="down">{state.message}</p>}
        {state.kind === 'loaded' && (
          <ul>
            {Object.entries(state.health.services).map(([name, serviceState]) => (
              <li key={name} className={serviceState}>
                {name}: {serviceState}
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer>
        <a href={DATA_LICENCE_URL} target="_blank" rel="noreferrer">
          {DATA_ATTRIBUTION}
        </a>
      </footer>
    </main>
  );
}
