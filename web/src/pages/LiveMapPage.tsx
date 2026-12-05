import { useMemo, useState } from 'react';
import { LiveMap } from '../components/LiveMap.js';
import { Sidebar } from '../components/Sidebar.js';
import { connectLive, useLiveData, type LiveSocket } from '../hooks/useLiveData.js';
import { useNow } from '../hooks/useNow.js';
import { filterGhosts } from '../lib/ghosts.js';
import { countByType, filterVehicles, liveRouteNumbers } from '../lib/vehicles.js';

interface Props {
  /** Tests pass a fake connection; the real app uses Socket.IO. */
  connect?: () => LiveSocket;
}

/** The live map with the sidebar: vehicles, alerts and ghost buses, pushed over Socket.IO. */
export function LiveMapPage({ connect = connectLive }: Props) {
  const { vehicles, alerts, ghosts, status } = useLiveData(connect);
  const [route, setRoute] = useState<string | null>(null);
  const now = useNow();

  // useMemo: only recompute when the data or the chosen route changes,
  // not on every one-second clock tick.
  const all = useMemo(() => vehicles?.data ?? [], [vehicles]);
  const shown = useMemo(() => filterVehicles(all, route), [all, route]);
  const shownGhosts = useMemo(() => filterGhosts(ghosts?.ghosts ?? [], route), [ghosts, route]);
  // A route whose only trip is a ghost has no live bus, but should still be pickable.
  const routes = useMemo(
    () => liveRouteNumbers([...all, ...(ghosts?.ghosts ?? [])]),
    [all, ghosts],
  );
  const routeAlerts = useMemo(
    () => (route ? (alerts?.data ?? []).filter((a) => a.routeIds.includes(route)) : []),
    [alerts, route],
  );

  return (
    <div className="layout">
      <Sidebar
        status={status}
        dataAgeSeconds={vehicles ? now - vehicles.feedTimestamp : null}
        routes={routes}
        selectedRoute={route}
        onSelectRoute={setRoute}
        counts={countByType(shown)}
        alerts={routeAlerts}
        ghostReport={ghosts}
        ghosts={shownGhosts}
        now={now}
      />
      <main className="map-area">
        <LiveMap vehicles={shown} ghosts={shownGhosts} route={route} now={now} />
      </main>
    </div>
  );
}
