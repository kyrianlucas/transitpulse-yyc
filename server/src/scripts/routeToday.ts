import '../env.js';
import pg from 'pg';
import { loadConfig } from '../config.js';
import { getTripsActiveAt, getTripsForRoute } from '../gtfs/schedule.js';
import { CALGARY_TZ, localDate } from '../gtfs/time.js';

/**
 * Usage: npm run gtfs:route -- 3
 * Shows today's timetable for one route and which of its trips should be on the road now.
 */
const route = process.argv[2] ?? '3';
const config = loadConfig();
const pool = new pg.Pool({ connectionString: config.DATABASE_URL });

const clock = (epochSeconds: number) =>
  new Date(epochSeconds * 1000).toLocaleTimeString('en-CA', {
    timeZone: CALGARY_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

try {
  const now = Math.floor(Date.now() / 1000);
  const today = localDate(now * 1000);
  const trips = await getTripsForRoute(pool, route, today);

  if (trips.length === 0) {
    console.log(
      `No trips found for route ${route} on ${today}. Did you run "npm run gtfs:import"?`,
    );
  } else {
    const first = trips[0]!;
    const last = trips[trips.length - 1]!;
    console.log(`Route ${route} on ${today}: ${trips.length} trips`);
    console.log(`  First trip: ${clock(first.startTime)} to ${first.headsign}`);
    console.log(`  Last trip:  ${clock(last.startTime)} to ${last.headsign}`);

    const running = (await getTripsActiveAt(pool, now)).filter((t) => t.routeShortName === route);
    console.log(`\nShould be on the road right now (${clock(now)}): ${running.length} trips`);
    for (const t of running.sort((a, b) => a.startTime - b.startTime)) {
      console.log(
        `  trip ${t.tripId}  ${clock(t.startTime)}-${clock(t.endTime)}  to ${t.headsign}`,
      );
    }
  }
} finally {
  await pool.end();
}
