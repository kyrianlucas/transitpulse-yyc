import { useMemo, useState, type ReactNode } from 'react';
import {
  DATA_ATTRIBUTION,
  DATA_LICENCE_URL,
  formatDelay,
  ON_TIME_WINDOW,
  type ReliabilityOverview,
  type ReliabilityStats,
  type RouteReliability,
} from '@transitpulse/shared';
import { ReliabilityHeatmap } from '../components/ReliabilityHeatmap.js';
import { useApi, type ApiState, type Fetcher } from '../hooks/useApi.js';
import { formatPct, isReliable, MIN_ARRIVALS } from '../lib/reliability.js';

const PERIODS = [7, 28, 90] as const;

interface Props {
  /** A route number to show one route, or null for the list of all routes. */
  route: string | null;
  /** Tests pass a fake fetch. */
  fetcher?: Fetcher;
}

export function ReliabilityPage({ route, fetcher }: Props) {
  const [days, setDays] = useState<number>(28);

  return (
    <div className="page">
      <header className="page__header">
        {route ? (
          <>
            <a href="#/reliability" className="back-link">
              ← All routes
            </a>
            <h1>Route {route} reliability</h1>
          </>
        ) : (
          <h1>Route reliability</h1>
        )}
        <label className="field field--inline">
          <span>Period</span>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {PERIODS.map((d) => (
              <option key={d} value={d}>
                Last {d} days
              </option>
            ))}
          </select>
        </label>
      </header>

      <p className="note">
        &ldquo;On time&rdquo; means at most {ON_TIME_WINDOW.earlySeconds / 60} minute early and at
        most {ON_TIME_WINDOW.lateSeconds / 60} minutes late at each stop. Numbers come from the live
        feed, recorded every 30 seconds while the worker runs.
      </p>

      {route ? (
        <RouteDetail route={route} days={days} fetcher={fetcher} />
      ) : (
        <RouteList days={days} fetcher={fetcher} />
      )}

      <footer className="page__footer">
        <a href={DATA_LICENCE_URL} target="_blank" rel="noreferrer">
          {DATA_ATTRIBUTION}
        </a>
      </footer>
    </div>
  );
}

/** Shows "Loading…" or the error, and the content once the data is here. */
function Loading<T>({ state, children }: { state: ApiState<T>; children: (data: T) => ReactNode }) {
  if (state.status === 'loading') return <p className="note">Loading…</p>;
  if (state.status === 'error') {
    return (
      <p className="error" role="alert">
        Could not load reliability: {state.message}
      </p>
    );
  }
  return <>{children(state.data)}</>;
}

type SortBy = 'route' | 'worst';

function RouteList({ days, fetcher }: { days: number; fetcher?: Fetcher }) {
  const state = useApi<ReliabilityOverview>(`/api/reliability?days=${days}`, fetcher);
  const [sortBy, setSortBy] = useState<SortBy>('worst');

  return (
    <Loading state={state}>
      {(data) =>
        data.routes.length === 0 ? (
          <p className="note">
            No history yet. Leave the worker running (<code>npm run dev:worker</code>) and numbers
            will start appearing within a few minutes.
          </p>
        ) : (
          <RouteTable routes={data.routes} sortBy={sortBy} onSortBy={setSortBy} />
        )
      }
    </Loading>
  );
}

function RouteTable({
  routes,
  sortBy,
  onSortBy,
}: {
  routes: ReliabilityOverview['routes'];
  sortBy: SortBy;
  onSortBy: (s: SortBy) => void;
}) {
  const sorted = useMemo(() => {
    // Routes with too little data go last either way: their percentages mean little.
    const enough = routes.filter(isReliable);
    const few = routes.filter((r) => !isReliable(r));
    if (sortBy === 'worst') enough.sort((a, b) => (a.onTimePct ?? 0) - (b.onTimePct ?? 0));
    return [...enough, ...few];
  }, [routes, sortBy]);

  return (
    <>
      <div className="segmented" role="group" aria-label="Sort routes">
        <button type="button" aria-pressed={sortBy === 'worst'} onClick={() => onSortBy('worst')}>
          Least on time first
        </button>
        <button type="button" aria-pressed={sortBy === 'route'} onClick={() => onSortBy('route')}>
          By route number
        </button>
      </div>
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Route</th>
            <th scope="col">On time</th>
            <th scope="col">Average</th>
            <th scope="col">Ghost trips</th>
            <th scope="col">Arrivals measured</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.route} className={isReliable(r) ? undefined : 'data-table__few'}>
              <th scope="row">
                <a href={`#/reliability/${r.route}`}>{r.route}</a>
              </th>
              <td>{isReliable(r) ? formatPct(r.onTimePct) : 'not enough data'}</td>
              <td>{r.avgDelaySeconds === null ? '–' : formatDelay(r.avgDelaySeconds)}</td>
              <td>{ghostText(r)}</td>
              <td>{r.arrivals.toLocaleString('en-CA')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function ghostText(s: ReliabilityStats): string {
  if (s.tripsChecked === 0) return '–';
  return `${s.ghostTrips} of ${s.tripsChecked.toLocaleString('en-CA')} (${formatPct(s.ghostPct)})`;
}

function RouteDetail({ route, days, fetcher }: { route: string; days: number; fetcher?: Fetcher }) {
  const state = useApi<RouteReliability>(`/api/reliability/${route}?days=${days}`, fetcher);

  return (
    <Loading state={state}>
      {(data) => {
        const s = data.overall;
        return (
          <>
            {!isReliable(s) && (
              <p className="note">
                Only {s.arrivals} arrivals measured so far (we like at least {MIN_ARRIVALS}), so
                these numbers may change a lot.
              </p>
            )}
            <dl className="cards">
              <div>
                <dt>On time</dt>
                <dd>{formatPct(s.onTimePct)}</dd>
              </div>
              <div>
                <dt>Early / late</dt>
                <dd>
                  {formatPct(s.earlyPct)} / {formatPct(s.latePct)}
                </dd>
              </div>
              <div>
                <dt>Average</dt>
                <dd>{s.avgDelaySeconds === null ? '–' : formatDelay(s.avgDelaySeconds)}</dd>
              </div>
              <div>
                <dt>Ghost trips</dt>
                <dd>{ghostText(s)}</dd>
              </div>
              <div>
                <dt>Cancelled trips</dt>
                <dd>{s.canceledTrips}</dd>
              </div>
            </dl>
            <ReliabilityHeatmap cells={data.cells} />
          </>
        );
      }}
    </Loading>
  );
}
