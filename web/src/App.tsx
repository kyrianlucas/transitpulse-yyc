import { useMemo, useState } from 'react';
import { LiveMap } from './components/LiveMap.js';
import { Sidebar } from './components/Sidebar.js';
import { connectLive, useLiveData, type LiveSocket } from './hooks/useLiveData.js';
import { useNow } from './hooks/useNow.js';
import { countByType, filterVehicles, liveRouteNumbers } from './lib/vehicles.js';

interface Props {
  /** Tests pass a fake connection; the real app uses Socket.IO. */
  connect?: () => LiveSocket;
}

export function App({ connect = connectLive }: Props) {
  const { vehicles, alerts, status } = useLiveData(connect);
  const [route, setRoute] = useState<string | null>(null);
  const now = useNow();

  // useMemo: only recompute when the data or the chosen route changes,
  // not on every one-second clock tick.
  const all = useMemo(() => vehicles?.data ?? [], [vehicles]);
  const shown = useMemo(() => filterVehicles(all, route), [all, route]);
  const routes = useMemo(() => liveRouteNumbers(all), [all]);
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
      />
      <main className="map-area">
        <LiveMap vehicles={shown} route={route} now={now} />
      </main>
    </div>
  );
}
