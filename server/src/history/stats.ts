import {
  ON_TIME_WINDOW,
  type ReliabilityCell,
  type ReliabilityOverview,
  type ReliabilityStats,
  type RouteReliability,
} from '@transitpulse/shared';
import type { Db } from '../gtfs/schedule.js';
import { CALGARY_TZ } from '../gtfs/time.js';

/*
 * Adds up the history the worker recorded (recorder.ts) into reliability numbers.
 *
 * Postgres does the counting: it is much faster to send back 168 small rows
 * (7 days x 24 hours) than hundreds of thousands of raw arrivals.
 */

/** Raw counts as they come back from Postgres; percentages are worked out in JS. */
interface Counts {
  arrivals: number;
  on_time: number;
  early: number;
  avg_delay: number | null;
  trips: number;
  ghosts: number;
  canceled: number;
}

const pct = (part: number, whole: number) =>
  whole === 0 ? null : Math.round((part / whole) * 1000) / 10;

export function toStats(c: Counts): ReliabilityStats {
  const late = c.arrivals - c.on_time - c.early;
  return {
    arrivals: c.arrivals,
    onTimePct: pct(c.on_time, c.arrivals),
    earlyPct: pct(c.early, c.arrivals),
    latePct: pct(late, c.arrivals),
    avgDelaySeconds: c.avg_delay === null ? null : Math.round(c.avg_delay),
    tripsChecked: c.trips,
    ghostTrips: c.ghosts,
    ghostPct: pct(c.ghosts, c.trips),
    canceledTrips: c.canceled,
  };
}

/**
 * Count both history tables for a period, grouped either per route (the overview)
 * or per route, day of week and hour plus a route total (one route's page).
 * `GROUPING SETS` lets one query return the per-hour rows AND the total:
 * the total is the row where dow and hour are NULL.
 */
function statsQuery(mode: 'perRoute' | 'routeGrid') {
  const routeFilter = mode === 'routeGrid' ? ' AND route_short_name = $3' : '';
  const groupBy = mode === 'routeGrid' ? 'GROUPING SETS ((route, dow, hour), (route))' : '(route)';
  // dow/hour only mean something on the grid; the overview fills them with NULL.
  const dowHour = mode === 'routeGrid' ? 'dow, hour' : 'NULL::int AS dow, NULL::int AS hour';

  /** Rows of one table in the period, with Calgary-time day of week and hour. */
  const base = (table: string, timeCol: string, cols: string) => `
    SELECT route_short_name AS route,
           extract(dow FROM ${timeCol} AT TIME ZONE '${CALGARY_TZ}')::int AS dow,
           extract(hour FROM ${timeCol} AT TIME ZONE '${CALGARY_TZ}')::int AS hour,
           ${cols}
    FROM ${table}
    WHERE ${timeCol} >= to_timestamp($1) AND ${timeCol} < to_timestamp($2)${routeFilter}`;

  return `
    WITH arrivals AS (
      SELECT route, ${dowHour},
             count(*)::int AS arrivals,
             count(*) FILTER (WHERE delay_seconds BETWEEN ${-ON_TIME_WINDOW.earlySeconds}
                                                     AND ${ON_TIME_WINDOW.lateSeconds})::int AS on_time,
             count(*) FILTER (WHERE delay_seconds < ${-ON_TIME_WINDOW.earlySeconds})::int AS early,
             avg(delay_seconds)::float8 AS avg_delay
      FROM (${base('stop_arrivals', 'scheduled_at', 'delay_seconds')}) a
      GROUP BY ${groupBy}
    ),
    trips AS (
      SELECT route, ${dowHour},
             count(*)::int AS trips,
             count(*) FILTER (WHERE was_ghost)::int AS ghosts,
             count(*) FILTER (WHERE was_canceled)::int AS canceled
      FROM (${base('trip_outcomes', 'scheduled_start', 'was_ghost, was_canceled')}) t
      GROUP BY ${groupBy}
    )
    SELECT coalesce(a.route, t.route) AS route,
           coalesce(a.dow, t.dow) AS dow,
           coalesce(a.hour, t.hour) AS hour,
           coalesce(a.arrivals, 0) AS arrivals, coalesce(a.on_time, 0) AS on_time,
           coalesce(a.early, 0) AS early, a.avg_delay,
           coalesce(t.trips, 0) AS trips, coalesce(t.ghosts, 0) AS ghosts,
           coalesce(t.canceled, 0) AS canceled
    FROM arrivals a
    FULL JOIN trips t
      ON a.route = t.route
     AND a.dow IS NOT DISTINCT FROM t.dow
     AND a.hour IS NOT DISTINCT FROM t.hour`;
}

type Row = Counts & { route: string | null; dow: number | null; hour: number | null };

const EMPTY: Counts = {
  arrivals: 0,
  on_time: 0,
  early: 0,
  avg_delay: null,
  trips: 0,
  ghosts: 0,
  canceled: 0,
};

export function createReliability(db: Db) {
  const period = (days: number, nowSeconds: number) => ({
    days,
    from: nowSeconds - days * 86_400,
    to: nowSeconds,
  });

  return {
    /** Every route that has history, with its overall numbers. */
    async overview(days: number, nowSeconds: number): Promise<ReliabilityOverview> {
      const p = period(days, nowSeconds);
      const { rows } = await db.query<Row>(statsQuery('perRoute'), [p.from, p.to]);
      const routes = rows
        .filter((r): r is Row & { route: string } => r.route !== null)
        .map((r) => ({ route: r.route, ...toStats(r) }))
        .sort((a, b) => a.route.localeCompare(b.route, 'en', { numeric: true }));
      return { ...p, routes };
    },

    /** One route: overall numbers plus a day-of-week x hour-of-day breakdown. */
    async forRoute(route: string, days: number, nowSeconds: number): Promise<RouteReliability> {
      const p = period(days, nowSeconds);
      const { rows } = await db.query<Row>(statsQuery('routeGrid'), [p.from, p.to, route]);
      const overallRow = rows.find((r) => r.dow === null);
      const cells: ReliabilityCell[] = rows
        .filter((r) => r.dow !== null && r.hour !== null)
        .map((r) => ({ dayOfWeek: r.dow!, hour: r.hour!, ...toStats(r) }))
        .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.hour - b.hour);
      return { ...p, route, overall: toStats(overallRow ?? EMPTY), cells };
    },
  };
}

export type Reliability = ReturnType<typeof createReliability>;
