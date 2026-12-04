import type { ServiceAlert } from '@transitpulse/shared';
import type { ConnectionStatus } from '../hooks/useLiveData.js';
import { formatAge } from '../lib/vehicles.js';

interface Props {
  status: ConnectionStatus;
  /** Seconds since the City generated the data on screen, or null before the first update. */
  dataAgeSeconds: number | null;
  routes: string[];
  selectedRoute: string | null;
  onSelectRoute: (route: string | null) => void;
  counts: { buses: number; trains: number; unknown: number };
  alerts: ServiceAlert[];
}

const STATUS_TEXT: Record<ConnectionStatus, string> = {
  connecting: 'Connecting…',
  live: 'Live',
  offline: 'Offline, reconnecting…',
};

export function Sidebar(props: Props) {
  const { status, dataAgeSeconds, routes, selectedRoute, onSelectRoute, counts, alerts } = props;
  const total = counts.buses + counts.trains + counts.unknown;

  return (
    <aside className="sidebar">
      <header>
        <h1>TransitPulse YYC</h1>
        <p className="tagline">Live Calgary Transit, ghost buses and route reliability</p>
      </header>

      <p className={`status status--${status}`} role="status">
        <span className="status__dot" aria-hidden="true" />
        {STATUS_TEXT[status]}
        {dataAgeSeconds !== null && <> · updated {formatAge(dataAgeSeconds)}</>}
      </p>

      <label className="field">
        <span>Route</span>
        <select value={selectedRoute ?? ''} onChange={(e) => onSelectRoute(e.target.value || null)}>
          <option value="">All routes</option>
          {routes.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </label>

      <dl className="stats">
        <div>
          <dt>On the map</dt>
          <dd>{total}</dd>
        </div>
        <div>
          <dt>Buses</dt>
          <dd>{counts.buses}</dd>
        </div>
        <div>
          <dt>CTrains</dt>
          <dd>{counts.trains}</dd>
        </div>
      </dl>
      {counts.trains === 0 && total > 0 && (
        <p className="note">Calgary&apos;s live feed doesn&apos;t include CTrain positions.</p>
      )}

      {selectedRoute && (
        <section aria-label="Service alerts">
          <h2>Alerts for route {selectedRoute}</h2>
          {alerts.length === 0 ? (
            <p className="note">No alerts right now.</p>
          ) : (
            <ul className="alerts">
              {alerts.map((a) => (
                <li key={a.id}>{a.header}</li>
              ))}
            </ul>
          )}
        </section>
      )}
    </aside>
  );
}
