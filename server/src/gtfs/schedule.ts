import type pg from 'pg';
import { CALGARY_TZ, localDate, previousDate, serviceDayStart } from './time.js';

/** Anything we can run a query on: the pool or a single client. */
export type Db = Pick<pg.Pool, 'query'>;

/*
 * Which "service" runs on a date?
 * calendar.txt gives weekly patterns ("weekdays from Nov 30 to Dec 18").
 * calendar_dates.txt adds exceptions ("not on Dec 25" / "Sunday service on Dec 25").
 * The SQL below combines both: the weekly pattern, minus removed dates, plus added dates.
 */
const ACTIVE_SERVICES_SQL = `
  SELECT c.service_id
  FROM gtfs_calendar c
  WHERE $1::date BETWEEN c.start_date AND c.end_date
    AND CASE extract(isodow FROM $1::date)
          WHEN 1 THEN c.monday    WHEN 2 THEN c.tuesday  WHEN 3 THEN c.wednesday
          WHEN 4 THEN c.thursday  WHEN 5 THEN c.friday   WHEN 6 THEN c.saturday
          ELSE c.sunday
        END
    AND NOT EXISTS (
      SELECT 1 FROM gtfs_calendar_dates d
      WHERE d.service_id = c.service_id AND d.date = $1::date AND d.exception_type = 2
    )
  UNION
  SELECT service_id FROM gtfs_calendar_dates
  WHERE date = $1::date AND exception_type = 1`;

export async function getActiveServiceIds(db: Db, date: string): Promise<string[]> {
  const { rows } = await db.query<{ service_id: string }>(ACTIVE_SERVICES_SQL, [date]);
  return rows.map((r) => r.service_id).sort();
}

export interface ServiceDay {
  /** "YYYY-MM-DD" */
  date: string;
  /** Unix seconds of "00:00:00" in GTFS time on that date (noon minus 12 h). */
  dayStart: number;
  /** The services (timetables) that run on that date. */
  serviceIds: string[];
}

/**
 * The service days that can have trips running at a moment: yesterday's (for
 * trips after midnight, like "25:10:00") and today's.
 * Which services run on a date only changes with a new timetable, so the
 * answers are cached for a few days.
 */
export function createServiceDays(db: Db, timeZone: string = CALGARY_TZ) {
  const cache = new Map<string, Promise<string[]>>();
  const servicesOn = (date: string) => {
    let ids = cache.get(date);
    if (!ids) {
      ids = getActiveServiceIds(db, date);
      // A failed query must not stay cached forever.
      ids.catch(() => cache.delete(date));
      cache.set(date, ids);
      if (cache.size > 7) cache.delete(cache.keys().next().value!);
    }
    return ids;
  };

  return async (epochSeconds: number): Promise<[ServiceDay, ServiceDay]> => {
    const today = localDate(epochSeconds * 1000, timeZone);
    const yesterday = previousDate(today);
    const [y, t] = await Promise.all([servicesOn(yesterday), servicesOn(today)]);
    return [
      { date: yesterday, dayStart: serviceDayStart(yesterday, timeZone), serviceIds: y },
      { date: today, dayStart: serviceDayStart(today, timeZone), serviceIds: t },
    ];
  };
}

export interface ScheduledTrip {
  tripId: string;
  routeId: string;
  routeShortName: string;
  headsign: string | null;
  directionId: number | null;
  /** The chain of trips one bus runs back to back (GTFS block_id). */
  blockId: string | null;
  /** 0 = CTrain, 3 = bus. */
  routeType: number;
  /** The service day this trip belongs to ("YYYY-MM-DD"). */
  serviceDate: string;
  /** Real start and end moments, as Unix seconds. */
  startTime: number;
  endTime: number;
}

interface TripRow {
  trip_id: string;
  route_id: string;
  short_name: string;
  headsign: string | null;
  direction_id: number | null;
  block_id: string | null;
  route_type: number;
  start_secs: number;
  end_secs: number;
}

function toScheduledTrip(row: TripRow, serviceDate: string, dayStart: number): ScheduledTrip {
  return {
    tripId: row.trip_id,
    routeId: row.route_id,
    routeShortName: row.short_name,
    headsign: row.headsign,
    directionId: row.direction_id,
    blockId: row.block_id,
    routeType: row.route_type,
    serviceDate,
    startTime: dayStart + row.start_secs,
    endTime: dayStart + row.end_secs,
  };
}

/** Every trip of one route (by the number riders see, e.g. "3") on one service day. */
export async function getTripsForRoute(
  db: Db,
  routeShortName: string,
  serviceDate: string,
): Promise<ScheduledTrip[]> {
  const { rows } = await db.query<TripRow>(
    `SELECT t.trip_id, t.route_id, r.short_name, r.route_type, t.headsign, t.direction_id,
            t.block_id, s.start_secs, s.end_secs
     FROM gtfs_trips t
     JOIN gtfs_routes r ON r.route_id = t.route_id
     JOIN gtfs_trip_spans s ON s.trip_id = t.trip_id
     WHERE r.short_name = $1
       AND t.service_id IN (${ACTIVE_SERVICES_SQL.replaceAll('$1', '$2')})
     ORDER BY s.start_secs, t.trip_id`,
    [routeShortName, serviceDate],
  );
  const dayStart = serviceDayStart(serviceDate);
  return rows.map((row) => toScheduledTrip(row, serviceDate, dayStart));
}

/**
 * Trips that the timetable says are on the road at a given moment.
 *
 * We check today's service day AND yesterday's, because a trip from yesterday's
 * schedule at "25:10:00" is running at 1:10 a.m. today.
 */
export async function getTripsActiveAt(
  db: Db,
  epochSeconds: number,
  timeZone: string = CALGARY_TZ,
): Promise<ScheduledTrip[]> {
  const today = localDate(epochSeconds * 1000, timeZone);
  const trips: ScheduledTrip[] = [];

  for (const serviceDate of [previousDate(today), today]) {
    const dayStart = serviceDayStart(serviceDate, timeZone);
    const secondsIntoDay = epochSeconds - dayStart;
    const { rows } = await db.query<TripRow>(
      `SELECT t.trip_id, t.route_id, r.short_name, r.route_type, t.headsign, t.direction_id,
              t.block_id, s.start_secs, s.end_secs
       FROM gtfs_trip_spans s
       JOIN gtfs_trips t ON t.trip_id = s.trip_id
       JOIN gtfs_routes r ON r.route_id = t.route_id
       WHERE s.start_secs <= $1 AND s.end_secs >= $1
         AND t.service_id IN (${ACTIVE_SERVICES_SQL.replaceAll('$1', '$2')})`,
      [secondsIntoDay, serviceDate],
    );
    trips.push(...rows.map((row) => toScheduledTrip(row, serviceDate, dayStart)));
  }
  return trips;
}

export interface TripRoute {
  routeId: string;
  routeShortName: string;
  /** 0 = CTrain, 3 = bus. */
  routeType: number;
  headsign: string | null;
  blockId: string | null;
}

/**
 * Calgary's live vehicle feed only says which trip a bus is on.
 * This looks up the route for many trips in one query.
 */
export async function getRoutesForTrips(
  db: Db,
  tripIds: string[],
): Promise<Map<string, TripRoute>> {
  if (tripIds.length === 0) return new Map();
  const { rows } = await db.query<{
    trip_id: string;
    route_id: string;
    short_name: string;
    route_type: number;
    headsign: string | null;
    block_id: string | null;
  }>(
    `SELECT t.trip_id, t.route_id, r.short_name, r.route_type, t.headsign, t.block_id
     FROM gtfs_trips t JOIN gtfs_routes r ON r.route_id = t.route_id
     WHERE t.trip_id = ANY($1::text[])`,
    [tripIds],
  );
  return new Map(
    rows.map((r) => [
      r.trip_id,
      {
        routeId: r.route_id,
        routeShortName: r.short_name,
        routeType: r.route_type,
        headsign: r.headsign,
        blockId: r.block_id,
      },
    ]),
  );
}

export interface ScheduledDeparture {
  tripId: string;
  stopSequence: number;
  routeShortName: string;
  routeType: number;
  headsign: string | null;
  /** Timetable departure from the stop (Unix seconds). */
  departsAt: number;
}

/**
 * What the timetable says leaves a stop between two moments.
 *
 * Trips that END at this stop are left out: you can't board a bus that is
 * finishing its trip here.
 */
export async function getScheduledDepartures(
  db: Db,
  stopId: string,
  serviceDays: ServiceDay[],
  fromSeconds: number,
  toSeconds: number,
): Promise<ScheduledDeparture[]> {
  const results: ScheduledDeparture[] = [];
  for (const day of serviceDays) {
    const { rows } = await db.query<{
      trip_id: string;
      stop_sequence: number;
      departure_secs: number;
      short_name: string;
      route_type: number;
      headsign: string | null;
    }>(
      `SELECT st.trip_id, st.stop_sequence, st.departure_secs, r.short_name, r.route_type, t.headsign
       FROM gtfs_stop_times st
       JOIN gtfs_trips t ON t.trip_id = st.trip_id
       JOIN gtfs_routes r ON r.route_id = t.route_id
       WHERE st.stop_id = $1
         AND st.departure_secs BETWEEN $2 AND $3
         AND t.service_id = ANY($4::text[])
         AND EXISTS (SELECT 1 FROM gtfs_stop_times n
                     WHERE n.trip_id = st.trip_id AND n.stop_sequence > st.stop_sequence)`,
      [stopId, fromSeconds - day.dayStart, toSeconds - day.dayStart, day.serviceIds],
    );
    for (const r of rows) {
      results.push({
        tripId: r.trip_id,
        stopSequence: r.stop_sequence,
        routeShortName: r.short_name,
        routeType: r.route_type,
        headsign: r.headsign,
        departsAt: day.dayStart + r.departure_secs,
      });
    }
  }
  return results.sort((a, b) => a.departsAt - b.departsAt);
}
