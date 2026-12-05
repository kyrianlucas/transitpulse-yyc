import type { Db } from '../gtfs/schedule.js';
import { serviceDayStart } from '../gtfs/time.js';

/** One timed stop on a trip, with its real time (Unix seconds) and location. */
export interface PathPoint {
  time: number;
  lat: number;
  lon: number;
}

/**
 * Where should the bus be at `now`, according to the timetable?
 *
 * Find the stop it should have just left and the stop it should reach next,
 * then place it in between by how much of that gap has passed ("linear
 * interpolation"). If it's 2 minutes into a 4-minute gap, it's halfway.
 * This is approximate (roads aren't straight lines) but good enough for a map pin.
 */
export function expectedPosition(
  path: PathPoint[],
  now: number,
): { lat: number; lon: number } | null {
  const first = path[0];
  const last = path[path.length - 1];
  if (!first || !last) return null;
  if (now <= first.time) return { lat: first.lat, lon: first.lon };
  if (now >= last.time) return { lat: last.lat, lon: last.lon };

  for (let i = 1; i < path.length; i++) {
    const next = path[i]!;
    const prev = path[i - 1]!;
    if (now <= next.time) {
      const span = next.time - prev.time;
      const fraction = span > 0 ? (now - prev.time) / span : 1;
      return {
        lat: prev.lat + (next.lat - prev.lat) * fraction,
        lon: prev.lon + (next.lon - prev.lon) * fraction,
      };
    }
  }
  return { lat: last.lat, lon: last.lon };
}

/** Load the timed stops for several trips at once (only ever a handful of ghosts). */
export async function getTripPaths(
  db: Db,
  trips: { tripId: string; serviceDate: string }[],
): Promise<Map<string, PathPoint[]>> {
  const paths = new Map<string, PathPoint[]>();
  if (trips.length === 0) return paths;

  const { rows } = await db.query<{
    trip_id: string;
    departure_secs: number;
    lat: number;
    lon: number;
  }>(
    `SELECT st.trip_id, st.departure_secs, s.lat, s.lon
     FROM gtfs_stop_times st JOIN gtfs_stops s ON s.stop_id = st.stop_id
     WHERE st.trip_id = ANY($1::text[])
     ORDER BY st.trip_id, st.stop_sequence`,
    [trips.map((t) => t.tripId)],
  );

  const dayStart = new Map(trips.map((t) => [t.tripId, serviceDayStart(t.serviceDate)]));
  for (const row of rows) {
    const start = dayStart.get(row.trip_id) ?? 0;
    const path = paths.get(row.trip_id) ?? [];
    path.push({ time: start + row.departure_secs, lat: row.lat, lon: row.lon });
    paths.set(row.trip_id, path);
  }
  return paths;
}
