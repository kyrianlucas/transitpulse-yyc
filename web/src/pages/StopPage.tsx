import { useEffect, useState } from 'react';
import {
  DATA_ATTRIBUTION,
  DATA_LICENCE_URL,
  type StopArrival,
  type StopArrivalsResponse,
  type StopSummary,
} from '@transitpulse/shared';
import { ShowState } from '../components/ShowState.js';
import { useApi, type Fetcher } from '../hooks/useApi.js';
import { useMyStop } from '../hooks/useMyStop.js';
import { useNow } from '../hooks/useNow.js';
import { formatWait, reliabilityText, statusText } from '../lib/arrivals.js';
import { formatClock } from '../lib/ghosts.js';
import { formatAge } from '../lib/vehicles.js';

/** Live predictions change every 30 s, so ask again that often. */
const REFRESH_MS = 30_000;

interface Props {
  stopId: string | null;
  fetcher?: Fetcher;
}

/** "My stop": find a stop, then see the next buses and how reliable they usually are. */
export function StopPage({ stopId, fetcher }: Props) {
  const [myStop, saveMyStop] = useMyStop();

  return (
    <div className="page">
      {stopId ? (
        <Arrivals stopId={stopId} fetcher={fetcher} myStop={myStop} onSave={saveMyStop} />
      ) : (
        <>
          <header className="page__header">
            <h1>My stop</h1>
          </header>
          {myStop && (
            <p className="my-stop">
              Your stop: <a href={`#/stop/${myStop.stopId}`}>{myStop.name}</a>
            </p>
          )}
          <StopSearch fetcher={fetcher} />
        </>
      )}
      <footer className="page__footer">
        <a href={DATA_LICENCE_URL} target="_blank" rel="noreferrer">
          {DATA_ATTRIBUTION}
        </a>
      </footer>
    </div>
  );
}

/* ---------- finding a stop ---------- */

function StopSearch({ fetcher }: { fetcher?: Fetcher }) {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');

  // Wait until typing pauses for a moment, instead of searching on every key press.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);

  return (
    <section aria-label="Find a stop">
      <label className="field">
        <span>Stop name or the number on the sign</span>
        <input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="e.g. Crowfoot or 9632"
          autoComplete="off"
        />
      </label>
      {query.length >= 2 && <StopResults query={query} fetcher={fetcher} />}
    </section>
  );
}

function StopResults({ query, fetcher }: { query: string; fetcher?: Fetcher }) {
  const state = useApi<StopSummary[]>(`/api/stops?q=${encodeURIComponent(query)}`, fetcher);
  return (
    <ShowState state={state}>
      {(stops) =>
        stops.length === 0 ? (
          <p className="note">No stops match &ldquo;{query}&rdquo;.</p>
        ) : (
          <ul className="stop-results">
            {stops.map((s) => (
              <li key={s.stopId}>
                <a href={`#/stop/${s.stopId}`}>
                  {s.name}
                  {s.stopCode && <span className="stop-code">#{s.stopCode}</span>}
                </a>
              </li>
            ))}
          </ul>
        )
      }
    </ShowState>
  );
}

/* ---------- next arrivals ---------- */

function Arrivals({
  stopId,
  fetcher,
  myStop,
  onSave,
}: {
  stopId: string;
  fetcher?: Fetcher;
  myStop: { stopId: string } | null;
  onSave: (stop: { stopId: string; name: string } | null) => void;
}) {
  const state = useApi<StopArrivalsResponse>(`/api/stops/${stopId}/arrivals`, fetcher, {
    refreshMs: REFRESH_MS,
  });
  const now = useNow();

  return (
    <ShowState state={state}>
      {(data) => {
        const isMine = myStop?.stopId === data.stop.stopId;
        const stats = new Map(data.reliability.routes.map((r) => [r.route, r.stats]));
        return (
          <>
            <header className="page__header">
              <div>
                <a href="#/stop" className="back-link">
                  ← Find another stop
                </a>
                <h1>
                  {data.stop.name}
                  {data.stop.stopCode && <span className="stop-code">#{data.stop.stopCode}</span>}
                </h1>
              </div>
              <button
                type="button"
                className="button"
                aria-pressed={isMine}
                onClick={() =>
                  onSave(isMine ? null : { stopId: data.stop.stopId, name: data.stop.name })
                }
              >
                {isMine ? '★ My stop' : '☆ Save as my stop'}
              </button>
            </header>

            <p className="note">
              {data.predictionsFeedTimestamp === null
                ? 'No live predictions right now, so these are timetable times.'
                : `Live predictions from ${formatAge(now - data.predictionsFeedTimestamp)}. Updates every 30 s.`}
            </p>

            {data.arrivals.length === 0 ? (
              <p className="note">No buses leave this stop in the next 90 minutes.</p>
            ) : (
              <ol className="arrivals" aria-label="Next buses">
                {data.arrivals.map((a) => (
                  <ArrivalRow
                    key={`${a.tripId}-${a.scheduledAt}`}
                    arrival={a}
                    now={now}
                    reliability={reliabilityText(
                      stats.get(a.routeShortName),
                      data.reliability.hour,
                      data.reliability.dayType,
                    )}
                  />
                ))}
              </ol>
            )}
          </>
        );
      }}
    </ShowState>
  );
}

function ArrivalRow({
  arrival: a,
  now,
  reliability,
}: {
  arrival: StopArrival;
  now: number;
  reliability: string;
}) {
  const gone = a.status === 'canceled' || a.status === 'skipped';
  return (
    <li className={`arrival arrival--${a.status}`}>
      <span className="arrival__route">{a.routeShortName}</span>
      <div className="arrival__main">
        <strong>{a.headsign ?? `Route ${a.routeShortName}`}</strong>
        <span className="arrival__status">{statusText(a)}</span>
        {a.noBusTracked && (
          <span className="arrival__warning">No bus is tracked on this trip right now</span>
        )}
        <span className="arrival__reliability">{reliability}</span>
      </div>
      <div className="arrival__time">
        {gone ? (
          <s>{formatClock(a.scheduledAt)}</s>
        ) : (
          <>
            <strong>{formatWait(a.expectedAt, now)}</strong>
            <span>{formatClock(a.expectedAt)}</span>
          </>
        )}
      </div>
    </li>
  );
}
