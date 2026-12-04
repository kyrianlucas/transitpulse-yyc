import type { RouteSummary, StopSummary } from '@transitpulse/shared';
import type { Db } from './schedule.js';

/**
 * Read-only lookups for the REST API: the list of routes and stop search.
 * Grouped behind one interface so API tests can pass in a fake.
 */
export interface Catalog {
  listRoutes(): Promise<RouteSummary[]>;
  searchStops(query: string, limit?: number): Promise<StopSummary[]>;
  getStop(stopId: string): Promise<StopSummary | null>;
}

interface StopRow {
  stop_id: string;
  stop_code: string | null;
  name: string;
  lat: number;
  lon: number;
}

const toStop = (r: StopRow): StopSummary => ({
  stopId: r.stop_id,
  stopCode: r.stop_code,
  name: r.name,
  lat: r.lat,
  lon: r.lon,
});

/** In a LIKE pattern, % and _ are wildcards. Escape them so a search for "50%" means "50%". */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function createCatalog(db: Db): Catalog {
  return {
    async listRoutes() {
      // Calgary has several route_ids per route number (one per timetable period),
      // so we group by the number riders know. Numbers sort numerically: 2, 3, 10, 201.
      const { rows } = await db.query<{
        short_name: string;
        long_name: string | null;
        route_type: number;
        color: string | null;
      }>(`
        SELECT short_name, max(long_name) AS long_name, min(route_type) AS route_type, max(color) AS color
        FROM gtfs_routes
        GROUP BY short_name
        ORDER BY (short_name ~ '^[0-9]+$') DESC,
                 NULLIF(regexp_replace(short_name, '[^0-9]', '', 'g'), '')::int,
                 short_name`);
      return rows.map((r) => ({
        shortName: r.short_name,
        longName: r.long_name,
        routeType: r.route_type,
        color: r.color,
      }));
    },

    async searchStops(query, limit = 20) {
      const q = query.trim();
      // Riders often know the 4-digit stop number on the sign, so an exact code match comes first.
      const { rows } = await db.query<StopRow>(
        `SELECT stop_id, stop_code, name, lat, lon
         FROM gtfs_stops
         WHERE location_type = 0
           AND (stop_code = $1 OR name ILIKE '%' || $2 || '%')
         ORDER BY (stop_code = $1) DESC, name
         LIMIT $3`,
        [q, escapeLike(q), limit],
      );
      return rows.map(toStop);
    },

    async getStop(stopId) {
      const { rows } = await db.query<StopRow>(
        'SELECT stop_id, stop_code, name, lat, lon FROM gtfs_stops WHERE stop_id = $1',
        [stopId],
      );
      return rows[0] ? toStop(rows[0]) : null;
    },
  };
}
