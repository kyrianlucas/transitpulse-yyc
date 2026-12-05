import type { GhostReport, GhostTrip, ServiceAlert } from '@transitpulse/shared';
import type { ConnectionStatus } from '../hooks/useLiveData.js';
import { formatClock, formatMissing } from '../lib/ghosts.js';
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
  /** The whole latest ghost check (for the city-wide numbers), or null before the first one. */
  ghostReport: GhostReport | null;
  /** Ghosts to list: all of them, or the chosen route's. */
  ghosts: GhostTrip[];
  now: number;
}

const STATUS_TEXT: Record<ConnectionStatus, string> = {
  connecting: 'Connecting…',
  live: 'Live',
  offline: 'Offline, reconnecting…',
};

export function Sidebar(props: Props) {
  const { status, dataAgeSeconds, routes, selectedRoute, onSelectRoute, counts, alerts } = props;
  const { ghostReport, ghosts, now } = props;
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

      <GhostSection report={ghostReport} ghosts={ghosts} route={selectedRoute} now={now} />
    </aside>
  );
}

/** Most ghosts we list by name; the rest are counted. */
const MAX_LISTED = 10;

function GhostSection(props: {
  report: GhostReport | null;
  ghosts: GhostTrip[];
  route: string | null;
  now: number;
}) {
  const { report, ghosts, route, now } = props;
  return (
    <section aria-label="Ghost buses" className="ghosts">
      <h2>{route ? `Ghost buses on route ${route}` : 'Ghost buses'}</h2>
      {!report ? (
        <p className="note">Waiting for the first ghost check…</p>
      ) : (
        <>
          <p className="ghosts__count">
            <strong>{ghosts.length}</strong> {ghosts.length === 1 ? 'trip has' : 'trips have'} no
            bus right now
          </p>
          {ghosts.length > 0 && (
            <ul className="ghosts__list">
              {ghosts.slice(0, MAX_LISTED).map((g) => (
                <li key={g.tripId}>
                  <span className="ghosts__route">{g.routeShortName}</span>
                  <span>
                    {g.headsign ?? 'Unknown destination'}
                    <small>
                      {' '}
                      · due {formatClock(g.startTime)} · {formatMissing(g.missingSince, now)}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {ghosts.length > MAX_LISTED && (
            <p className="note">…and {ghosts.length - MAX_LISTED} more.</p>
          )}
          {!route && (
            <p className="note">
              Of {report.scheduled} buses due now: {report.tracked} tracked, {report.covered} still
              on their previous trip, {report.pending} briefly missing, {report.canceled} cancelled
              {report.finishedEarly > 0 && <>, {report.finishedEarly} finishing early</>}.
            </p>
          )}
        </>
      )}
    </section>
  );
}
