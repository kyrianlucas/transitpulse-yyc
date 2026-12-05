import type { ServiceAlert, TripUpdate, VehiclePosition } from './realtime.js';

/**
 * Shapes of the JSON the REST API returns.
 * The server builds these and the React app reads them, so both sides share
 * one definition and TypeScript catches any mismatch.
 */

/** Route type numbers from GTFS that Calgary uses. */
export const ROUTE_TYPE = { CTRAIN: 0, BUS: 3 } as const;

/** A live vehicle plus the route details we looked up in the timetable. */
export interface LiveVehicle extends VehiclePosition {
  /** The number riders see, e.g. "3" or "201". Null if the trip isn't in the timetable. */
  routeShortName: string | null;
  /** 0 = CTrain, 3 = bus. */
  routeType: number | null;
  headsign: string | null;
  /** The chain of trips this bus runs back to back (GTFS block_id). */
  blockId: string | null;
}

/** What the worker stores in Redis for each feed: the latest full copy. */
export interface LiveSnapshot<T> {
  feedTimestamp: number;
  fetchedAt: number;
  data: T[];
}

export type VehiclesSnapshot = LiveSnapshot<LiveVehicle>;
export type TripUpdatesSnapshot = LiveSnapshot<TripUpdate>;
export type AlertsSnapshot = LiveSnapshot<ServiceAlert>;

/** API responses for live data add how old the data is. */
export type LiveResponse<T> = LiveSnapshot<T> & {
  /** Seconds between the City generating the feed and this response. */
  ageSeconds: number;
};

export interface RouteSummary {
  shortName: string;
  longName: string | null;
  routeType: number;
  color: string | null;
}

export interface StopSummary {
  stopId: string;
  stopCode: string | null;
  name: string;
  lat: number;
  lon: number;
}

export interface ApiError {
  error: string;
}
