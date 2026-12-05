import type {
  AlertsSnapshot,
  FeedKind,
  GhostReport,
  TripUpdatesSnapshot,
  VehiclesSnapshot,
} from '@transitpulse/shared';
import type { KeyValueStore } from './keyValue.js';

/**
 * Where the latest live data lives.
 *
 * Why Redis and not Postgres? This data is replaced completely every 30 seconds
 * and read on every page load. Redis keeps it in memory, so reads are very fast,
 * and nothing needs to be kept long-term. (Delay *history* goes to Postgres in Phase 6.)
 *
 * We store each kind as ONE JSON value, because clients always want the whole set
 * ("all vehicles") rather than one vehicle at a time.
 */

/** The three City feeds, plus the ghost report our worker works out from them. */
export type LiveKind = FeedKind | 'ghosts';

export const LIVE_KEYS: Record<LiveKind, string> = {
  vehiclePositions: 'live:vehiclePositions',
  tripUpdates: 'live:tripUpdates',
  alerts: 'live:alerts',
  ghosts: 'live:ghosts',
};

/** Pub/sub channel the worker announces new data on. The Socket.IO broadcaster listens to it. */
export const LIVE_UPDATES_CHANNEL = 'live:updates';

/**
 * If the worker stops, the data expires instead of showing frozen buses forever.
 * 5 minutes = 10 missed polls, enough to ride out a short outage.
 */
export const LIVE_TTL_SECONDS = 5 * 60;

export interface LiveUpdateMessage {
  kind: LiveKind;
  feedTimestamp: number;
}

export interface LiveStore {
  saveVehicles(snapshot: VehiclesSnapshot): Promise<void>;
  saveTripUpdates(snapshot: TripUpdatesSnapshot): Promise<void>;
  saveAlerts(snapshot: AlertsSnapshot): Promise<void>;
  saveGhosts(report: GhostReport): Promise<void>;
  getVehicles(): Promise<VehiclesSnapshot | null>;
  getTripUpdates(): Promise<TripUpdatesSnapshot | null>;
  getAlerts(): Promise<AlertsSnapshot | null>;
  getGhosts(): Promise<GhostReport | null>;
}

export function createLiveStore(kv: KeyValueStore): LiveStore {
  async function save(kind: LiveKind, value: unknown, feedTimestamp: number) {
    await kv.setWithTtl(LIVE_KEYS[kind], JSON.stringify(value), LIVE_TTL_SECONDS);
    const message: LiveUpdateMessage = { kind, feedTimestamp };
    await kv.publish(LIVE_UPDATES_CHANNEL, JSON.stringify(message));
  }

  async function load<T>(kind: LiveKind): Promise<T | null> {
    const json = await kv.get(LIVE_KEYS[kind]);
    return json ? (JSON.parse(json) as T) : null;
  }

  return {
    saveVehicles: (s) => save('vehiclePositions', s, s.feedTimestamp),
    saveTripUpdates: (s) => save('tripUpdates', s, s.feedTimestamp),
    saveAlerts: (s) => save('alerts', s, s.feedTimestamp),
    saveGhosts: (r) => save('ghosts', r, r.checkedAt),
    getVehicles: () => load('vehiclePositions'),
    getTripUpdates: () => load('tripUpdates'),
    getAlerts: () => load('alerts'),
    getGhosts: () => load('ghosts'),
  };
}
