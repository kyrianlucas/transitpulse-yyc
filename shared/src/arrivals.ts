import type { StopSummary } from './api.js';
import type { ReliabilityStats } from './reliability.js';

/**
 * - live:      Calgary Transit predicts when this bus will arrive
 * - scheduled: no prediction yet; this is the timetable time
 * - canceled:  the trip was cancelled
 * - skipped:   the bus will not stop here (e.g. a detour)
 */
export type ArrivalStatus = 'live' | 'scheduled' | 'canceled' | 'skipped';

export interface StopArrival {
  tripId: string;
  routeShortName: string;
  headsign: string | null;
  /** Timetable departure from this stop (Unix seconds). */
  scheduledAt: number;
  /** Best guess: the prediction when there is one, otherwise the timetable. */
  expectedAt: number;
  /** expectedAt minus scheduledAt; null without a live prediction. */
  delaySeconds: number | null;
  status: ArrivalStatus;
  /** The trip is a ghost right now: scheduled, but no bus is tracked on it. */
  noBusTracked: boolean;
}

/** "How reliable is this route at this time of day?" from recorded history. */
export interface RouteHourReliability {
  route: string;
  stats: ReliabilityStats;
}

export interface StopArrivalsResponse {
  stop: StopSummary;
  /** The moment the answer was worked out (Unix seconds). */
  now: number;
  /** When the City generated the predictions used, or null if there were none. */
  predictionsFeedTimestamp: number | null;
  arrivals: StopArrival[];
  /** For each route in `arrivals`, how it has done at this hour on this kind of day. */
  reliability: {
    hour: number;
    dayType: 'weekday' | 'weekend';
    days: number;
    routes: RouteHourReliability[];
  };
}
