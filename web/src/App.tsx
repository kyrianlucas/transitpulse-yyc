import { connectLive, type LiveSocket } from './hooks/useLiveData.js';
import type { Fetcher } from './hooks/useApi.js';
import { useHashRoute } from './hooks/useHashRoute.js';
import { LiveMapPage } from './pages/LiveMapPage.js';
import { ReliabilityPage } from './pages/ReliabilityPage.js';
import { StopPage } from './pages/StopPage.js';

interface Props {
  /** Tests pass a fake connection; the real app uses Socket.IO. */
  connect?: () => LiveSocket;
  /** Tests pass a fake fetch; the real app uses the browser's. */
  fetcher?: Fetcher;
}

/** The app shell: a top bar with the pages, and the page the URL asks for. */
export function App({ connect = connectLive, fetcher }: Props) {
  const page = useHashRoute();

  return (
    <div className="app">
      <nav className="topbar" aria-label="Main">
        <a href="#/" className="topbar__brand">
          TransitPulse YYC
        </a>
        <a href="#/" aria-current={page.name === 'map' ? 'page' : undefined}>
          Live map
        </a>
        <a href="#/stop" aria-current={page.name === 'stop' ? 'page' : undefined}>
          My stop
        </a>
        <a href="#/reliability" aria-current={page.name === 'reliability' ? 'page' : undefined}>
          Reliability
        </a>
      </nav>
      {/* Only the live map keeps a Socket.IO connection open. */}
      {page.name === 'map' && <LiveMapPage connect={connect} />}
      {page.name === 'stop' && <StopPage stopId={page.stopId} fetcher={fetcher} />}
      {page.name === 'reliability' && <ReliabilityPage route={page.route} fetcher={fetcher} />}
    </div>
  );
}
