import { ROUTE_TYPE, type TripUpdate } from '@transitpulse/shared';
import { getActiveServiceIds, type Db, type ScheduledTrip } from '../gtfs/schedule.js';
import { localDate, previousDate, serviceDayStart } from '../gtfs/time.js';

/*
 * Writes down what happened, so we can add it up later (see stats.ts).
 *
 *  - Arrivals: each trip update predicts when the bus reaches each of its next stops.
 *    When a stop is about to be reached (or was just passed) we save
 *    "scheduled vs predicted" for it. We keep overwriting the same row on every
 *    poll, so the row ends up holding the last prediction before the bus got
 *    there, which is the closest thing to the real arrival time the feed offers.
 *
 *  - Trip outcomes: after each ghost check we save, for every bus trip that should
 *    be running, whether it has been a ghost or cancelled.
 */

/** Save a stop once the bus is predicted to reach it within this many seconds... */
export const ARRIVING_WITHIN_SECONDS = 60;
/** ...and keep updating it until this long after (feeds keep passed stops a little while). */
const PASSED_FOR_SECONDS = 15 * 60;
/** Delays bigger than this are bad data (wrong trip, broken prediction), not lateness. */
export const MAX_BELIEVABLE_DELAY_SECONDS = 2 * 3600;
/** Keep this much history. */
export const RETENTION_DAYS = 90;

export interface ArrivalCandidate {
  tripId: string;
  stopSequence: number;
  /** Predicted arrival, Unix seconds. */
  predicted: number;
}

/**
 * Which predictions are worth saving right now: stops the bus is reaching or
 * has just passed. Pure function, so it is easy to test.
 */
export function arrivingStops(updates: TripUpdate[], feedTime: number): ArrivalCandidate[] {
  const out: ArrivalCandidate[] = [];
  for (const trip of updates) {
    if (trip.canceled) continue;
    for (const stop of trip.stopTimeUpdates) {
      // Only real arrival predictions. At a trip's first stop Calgary sends no
      // arrival and a departure time that is just "now", even for trips that
      // start in two hours, so it would look like a bus 2 hours early.
      const predicted = stop.arrivalTime;
      if (stop.skipped || predicted === null || stop.stopSequence === null) continue;
      if (predicted > feedTime + ARRIVING_WITHIN_SECONDS) continue;
      if (predicted < feedTime - PASSED_FOR_SECONDS) continue;
      out.push({ tripId: trip.tripId, stopSequence: stop.stopSequence, predicted });
    }
  }
  return out;
}

export function createHistoryRecorder(db: Db) {
  // Which services run on a date only changes with a new timetable; cache it per date.
  const servicesCache = new Map<string, Promise<string[]>>();
  const servicesOn = (date: string) => {
    let ids = servicesCache.get(date);
    if (!ids) {
      ids = getActiveServiceIds(db, date);
      servicesCache.set(date, ids);
      if (servicesCache.size > 7) servicesCache.delete(servicesCache.keys().next().value!);
    }
    return ids;
  };

  return {
    /** Save arrivals from one trip-updates feed. Returns how many rows were written. */
    async recordArrivals(updates: TripUpdate[], feedTime: number): Promise<number> {
      const stops = arrivingStops(updates, feedTime);
      if (stops.length === 0) return 0;

      // A trip running now belongs to today's service day or, after midnight,
      // yesterday's. We offer the database both; the scheduled time that is
      // within 2 hours of the prediction picks the right one (they are 24 h apart).
      const today = localDate(feedTime * 1000);
      const yesterday = previousDate(today);
      const [todayServices, yesterdayServices] = await Promise.all([
        servicesOn(today),
        servicesOn(yesterday),
      ]);

      const result = await db.query(
        `INSERT INTO stop_arrivals (service_date, trip_id, stop_sequence, stop_id, route_short_name,
                                    scheduled_at, delay_seconds, observed_at)
         SELECT d.service_date, u.trip_id, u.stop_sequence, st.stop_id, r.short_name,
                to_timestamp(d.day_start + st.arrival_secs),
                u.predicted - (d.day_start + st.arrival_secs),
                to_timestamp($4)
         FROM unnest($1::text[], $2::int[], $3::bigint[]) AS u(trip_id, stop_sequence, predicted)
         JOIN gtfs_stop_times st ON st.trip_id = u.trip_id AND st.stop_sequence = u.stop_sequence
         JOIN gtfs_trips t ON t.trip_id = u.trip_id
         JOIN gtfs_routes r ON r.route_id = t.route_id AND r.route_type = ${ROUTE_TYPE.BUS}
         JOIN (VALUES ($5::date, $6::bigint, $7::text[]), ($8::date, $9::bigint, $10::text[]))
              AS d(service_date, day_start, services) ON t.service_id = ANY(d.services)
         WHERE abs(u.predicted - (d.day_start + st.arrival_secs)) <= $11
         ON CONFLICT (service_date, trip_id, stop_sequence) DO UPDATE
           SET delay_seconds = EXCLUDED.delay_seconds, observed_at = EXCLUDED.observed_at
           WHERE stop_arrivals.observed_at <= EXCLUDED.observed_at`,
        [
          stops.map((s) => s.tripId),
          stops.map((s) => s.stopSequence),
          stops.map((s) => s.predicted),
          feedTime,
          today,
          serviceDayStart(today),
          todayServices,
          yesterday,
          serviceDayStart(yesterday),
          yesterdayServices,
          MAX_BELIEVABLE_DELAY_SECONDS,
        ],
      );
      return result.rowCount ?? 0;
    },

    /** Save the outcome of one ghost check for every bus trip it looked at. */
    async recordTripChecks(
      trips: ScheduledTrip[],
      ghostTripIds: ReadonlySet<string>,
      canceledTripIds: ReadonlySet<string>,
      checkedAt: number,
    ): Promise<void> {
      const buses = trips.filter((t) => t.routeType === ROUTE_TYPE.BUS);
      if (buses.length === 0) return;
      await db.query(
        `INSERT INTO trip_outcomes (service_date, trip_id, route_short_name, scheduled_start,
                                    was_ghost, was_canceled, first_checked_at, last_checked_at)
         SELECT u.service_date, u.trip_id, u.route, to_timestamp(u.start_time),
                u.ghost, u.canceled, to_timestamp($7), to_timestamp($7)
         FROM unnest($1::date[], $2::text[], $3::text[], $4::bigint[], $5::boolean[], $6::boolean[])
              AS u(service_date, trip_id, route, start_time, ghost, canceled)
         ON CONFLICT (service_date, trip_id) DO UPDATE
           SET was_ghost = trip_outcomes.was_ghost OR EXCLUDED.was_ghost,
               was_canceled = trip_outcomes.was_canceled OR EXCLUDED.was_canceled,
               last_checked_at = EXCLUDED.last_checked_at`,
        [
          buses.map((t) => t.serviceDate),
          buses.map((t) => t.tripId),
          buses.map((t) => t.routeShortName),
          buses.map((t) => t.startTime),
          buses.map((t) => ghostTripIds.has(t.tripId)),
          buses.map((t) => canceledTripIds.has(t.tripId)),
          checkedAt,
        ],
      );
    },

    /** Delete history older than the retention period. Returns rows deleted. */
    async prune(nowSeconds: number, days = RETENTION_DAYS): Promise<number> {
      const cutoff = nowSeconds - days * 86_400;
      const a = await db.query('DELETE FROM stop_arrivals WHERE scheduled_at < to_timestamp($1)', [
        cutoff,
      ]);
      const b = await db.query(
        'DELETE FROM trip_outcomes WHERE scheduled_start < to_timestamp($1)',
        [cutoff],
      );
      return (a.rowCount ?? 0) + (b.rowCount ?? 0);
    },
  };
}

export type HistoryRecorder = ReturnType<typeof createHistoryRecorder>;
