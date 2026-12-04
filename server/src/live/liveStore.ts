import type {
  AlertsSnapshot,
  FeedKind,
  LiveSnapshot,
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
 * We store each feed as ONE JSON value, because clients always want the whole set
 * ("all vehicles") rather than one vehicle at a time.
 */

export const LIVE_KEYS: Record<FeedKind, string> = {
  vehiclePositions: 'live:vehiclePositions',
  tripUpdates: 'live:tripUpdates',
  alerts: 'live:alerts',
};

/** Pub/sub channel the worker announces new data on. Socket.IO listens to it in Phase 4. */
export const LIVE_UPDATES_CHANNEL = 'live:updates';

/**
 * If the worker stops, the data expires instead of showing frozen buses forever.
 * 5 minutes = 10 missed polls, enough to ride out a short outage.
 */
export const LIVE_TTL_SECONDS = 5 * 60;

export interface LiveUpdateMessage {
  kind: FeedKind;
  feedTimestamp: number;
}

export interface LiveStore {
  saveVehicles(snapshot: VehiclesSnapshot): Promise<void>;
  saveTripUpdates(snapshot: TripUpdatesSnapshot): Promise<void>;
  saveAlerts(snapshot: AlertsSnapshot): Promise<void>;
  getVehicles(): Promise<VehiclesSnapshot | null>;
  getTripUpdates(): Promise<TripUpdatesSnapshot | null>;
  getAlerts(): Promise<AlertsSnapshot | null>;
}

export function createLiveStore(kv: KeyValueStore): LiveStore {
  async function save<T>(kind: FeedKind, snapshot: LiveSnapshot<T>) {
    await kv.setWithTtl(LIVE_KEYS[kind], JSON.stringify(snapshot), LIVE_TTL_SECONDS);
    const message: LiveUpdateMessage = { kind, feedTimestamp: snapshot.feedTimestamp };
    await kv.publish(LIVE_UPDATES_CHANNEL, JSON.stringify(message));
  }

  async function load<T>(kind: FeedKind): Promise<LiveSnapshot<T> | null> {
    const json = await kv.get(LIVE_KEYS[kind]);
    return json ? (JSON.parse(json) as LiveSnapshot<T>) : null;
  }

  return {
    saveVehicles: (s) => save('vehiclePositions', s),
    saveTripUpdates: (s) => save('tripUpdates', s),
    saveAlerts: (s) => save('alerts', s),
    getVehicles: () => load('vehiclePositions'),
    getTripUpdates: () => load('tripUpdates'),
    getAlerts: () => load('alerts'),
  };
}
