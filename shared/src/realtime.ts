/**
 * Our own simple shapes for GTFS-Realtime data.
 *
 * The raw protobuf objects are large and full of optional fields. We convert them
 * once, in the worker, into these small types. Everything else in the app (Redis,
 * Socket.IO, React) only ever sees these.
 *
 * All times are Unix timestamps in seconds (UTC), like GTFS-Realtime itself.
 */

export type FeedKind = 'vehiclePositions' | 'tripUpdates' | 'alerts';

export interface VehiclePosition {
  vehicleId: string;
  tripId: string | null;
  /** Calgary's feed leaves this empty; Phase 2 fills it from the static schedule. */
  routeId: string | null;
  lat: number;
  lon: number;
  bearing: number | null;
  /** When the vehicle reported. Falls back to the feed time when the vehicle sent none. */
  timestamp: number;
}

export interface StopTimePrediction {
  stopId: string | null;
  stopSequence: number | null;
  arrivalTime: number | null;
  departureTime: number | null;
  /** True when the vehicle will not stop here (SKIPPED). */
  skipped: boolean;
}

export interface TripUpdate {
  tripId: string;
  routeId: string | null;
  vehicleId: string | null;
  /** The agency cancelled this trip. A cancelled trip is not a ghost: riders were told. */
  canceled: boolean;
  stopTimeUpdates: StopTimePrediction[];
}

export interface ServiceAlert {
  id: string;
  header: string;
  /** Plain text: the feed sends HTML, which we strip. */
  description: string;
  /** e.g. DETOUR, REDUCED_SERVICE, ACCESSIBILITY_ISSUE. */
  effect: string | null;
  activePeriods: { start: number | null; end: number | null }[];
  routeIds: string[];
  stopIds: string[];
}

interface FeedUpdateBase {
  /** When the City generated the feed (its header timestamp). */
  feedTimestamp: number;
  /** When our worker downloaded it. */
  fetchedAt: number;
}

export type FeedUpdate =
  | (FeedUpdateBase & { kind: 'vehiclePositions'; data: VehiclePosition[] })
  | (FeedUpdateBase & { kind: 'tripUpdates'; data: TripUpdate[] })
  | (FeedUpdateBase & { kind: 'alerts'; data: ServiceAlert[] });
