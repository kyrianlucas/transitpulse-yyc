import type { StopArrival, TripUpdate } from '@transitpulse/shared';
import type { ScheduledDeparture } from '../gtfs/schedule.js';
import { MAX_BELIEVABLE_DELAY_SECONDS } from '../history/recorder.js';

/** Keep showing a bus for this long after its expected time (it may be at the stop now). */
export const JUST_LEFT_SECONDS = 30;

/** Live predictions, indexed so each lookup is instant. */
export interface PredictionIndex {
  /** "tripId|stopSequence" -> prediction for that stop. */
  stops: Map<string, { arrivalTime: number | null; skipped: boolean }>;
  canceledTripIds: Set<string>;
}

export const EMPTY_PREDICTIONS: PredictionIndex = { stops: new Map(), canceledTripIds: new Set() };

export function indexPredictions(updates: TripUpdate[]): PredictionIndex {
  const stops: PredictionIndex['stops'] = new Map();
  const canceledTripIds = new Set<string>();
  for (const trip of updates) {
    if (trip.canceled) canceledTripIds.add(trip.tripId);
    for (const s of trip.stopTimeUpdates) {
      if (s.stopSequence === null) continue;
      stops.set(`${trip.tripId}|${s.stopSequence}`, {
        arrivalTime: s.arrivalTime,
        skipped: s.skipped,
      });
    }
  }
  return { stops, canceledTripIds };
}

/**
 * Combine the timetable with live predictions into "next arrivals":
 *
 *  - a live prediction wins over the timetable (status "live"),
 *  - no prediction: show the timetable time (status "scheduled"),
 *  - cancelled trips and skipped stops stay in the list, marked, so riders know,
 *  - buses that have already left drop out,
 *  - trips with no bus at all right now (ghosts) get a warning.
 *
 * Only arrival predictions are used: Calgary's departure time at a trip's first
 * stop is just "now", not a prediction (see Phase 6).
 */
export function mergeArrivals(
  scheduled: ScheduledDeparture[],
  predictions: PredictionIndex,
  ghostTripIds: ReadonlySet<string>,
  now: number,
  limit: number,
): StopArrival[] {
  const arrivals: StopArrival[] = [];

  for (const dep of scheduled) {
    const prediction = predictions.stops.get(`${dep.tripId}|${dep.stopSequence}`);
    const predicted = prediction?.arrivalTime ?? null;
    // A prediction hours away from the timetable belongs to some other day or is broken.
    const believable =
      predicted !== null && Math.abs(predicted - dep.departsAt) <= MAX_BELIEVABLE_DELAY_SECONDS;

    let status: StopArrival['status'] = believable ? 'live' : 'scheduled';
    if (prediction?.skipped) status = 'skipped';
    if (predictions.canceledTripIds.has(dep.tripId)) status = 'canceled';

    const expectedAt = status === 'live' ? predicted! : dep.departsAt;
    if (expectedAt < now - JUST_LEFT_SECONDS) continue;

    arrivals.push({
      tripId: dep.tripId,
      routeShortName: dep.routeShortName,
      headsign: dep.headsign,
      scheduledAt: dep.departsAt,
      expectedAt,
      delaySeconds: status === 'live' ? expectedAt - dep.departsAt : null,
      status,
      noBusTracked: ghostTripIds.has(dep.tripId) && status !== 'canceled',
    });
  }

  return arrivals.sort((a, b) => a.expectedAt - b.expectedAt).slice(0, limit);
}
