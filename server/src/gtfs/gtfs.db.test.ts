import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../db/migrate.js';
import { createTestDb, TEST_DATABASE_URL as url } from '../db/testDb.js';
import { createCatalog } from './catalog.js';
import { importGtfsZip } from './importer.js';
import {
  createServiceDays,
  getActiveServiceIds,
  getScheduledDepartures,
  getRoutesForTrips,
  getTripsActiveAt,
  getTripsForRoute,
} from './schedule.js';
import { serviceDayStart } from './time.js';

/*
 * These tests use a real Postgres database (TEST_DATABASE_URL; see db/testDb.ts).
 * Locally: docker compose up -d. In CI: GitHub Actions starts a Postgres service.
 */

/** A tiny, handmade timetable that covers the tricky cases. */
const FEED = {
  'agency.txt':
    'agency_name,agency_url,agency_timezone\nTest Transit,https://example.com,America/Edmonton\n',
  'routes.txt': [
    'route_id,route_short_name,route_long_name,route_type',
    // Two IDs for the same route number, like Calgary's real feed.
    '3-20800,3,"Sandstone/Elbow Dr SW",3',
    '3-20803,3,"Sandstone/Elbow Dr SW",3',
    '201-1,201,"Red Line",0',
  ].join('\n'),
  'stops.txt': [
    'stop_id,stop_code,stop_name,stop_lat,stop_lon',
    'S1,1,"First St",  51.05,-114.07',
    'S2,2,"Second St",51.06,-114.08',
    'S3,1700,"Hidden Creek 50% Plaza",51.15,-114.1',
  ].join('\n'),
  'calendar.txt': [
    'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date',
    'WK,1,1,1,1,1,0,0,20261130,20261218',
    'SAT,0,0,0,0,0,1,0,20261130,20261218',
  ].join('\n'),
  'calendar_dates.txt': [
    'service_id,date,exception_type',
    'WK,20261204,2', // no weekday service on Friday Dec 4 ...
    'HOL,20261204,1', // ... holiday service instead
  ].join('\n'),
  'trips.txt': [
    'route_id,service_id,trip_id,trip_headsign,direction_id',
    '3-20800,WK,T1,"Downtown",0',
    '3-20803,WK,T2,"Late Night",1', // runs after midnight
    '3-20800,SAT,T3,"Saturday",0',
    '201-1,HOL,T4,"Holiday Train",0',
  ].join('\n'),
  'stop_times.txt': [
    'trip_id,arrival_time,departure_time,stop_id,stop_sequence',
    'T1,08:00:00,08:00:00,S1,1',
    'T1,08:30:00,08:30:00,S2,2',
    'T2,25:10:00,25:10:00,S1,1',
    'T2,25:40:00,25:40:00,S2,2',
    'T3,09:00:00,09:00:00,S1,1',
    'T3,09:20:00,09:20:00,S2,2',
    'T4,10:00:00,10:00:00,S1,1',
    'T4,10:15:00,10:15:00,S2,2',
  ].join('\n'),
};

function writeZip(dir: string, name: string, files: Record<string, string>): string {
  const path = join(dir, name);
  const entries = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]));
  writeFileSync(path, zipSync(entries));
  return path;
}

describe.skipIf(!url)('GTFS import and schedule queries (Postgres)', () => {
  let pool: pg.Pool;
  let dir: string;

  beforeAll(async () => {
    pool = await createTestDb('test_gtfs');
    dir = mkdtempSync(join(tmpdir(), 'gtfs-test-'));
    await importGtfsZip(pool, writeZip(dir, 'feed.zip', FEED));
  });

  afterAll(async () => {
    await pool?.end();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('runs each migration only once', async () => {
    expect(await runMigrations(pool)).toEqual([]);
  });

  it('loads every table and pre-computes trip spans', async () => {
    const { rows } = await pool.query(
      'SELECT start_secs, end_secs, stop_count FROM gtfs_trip_spans WHERE trip_id = $1',
      ['T2'],
    );
    expect(rows[0]).toEqual({ start_secs: 90_600, end_secs: 92_400, stop_count: 2 });

    const imports = await pool.query('SELECT row_counts FROM gtfs_imports');
    expect(imports.rows[0].row_counts).toMatchObject({ gtfs_routes: 3, gtfs_stop_times: 8 });
  });

  it('works out which services run on a date, including holiday exceptions', async () => {
    expect(await getActiveServiceIds(pool, '2026-12-03')).toEqual(['WK']); // Thursday
    expect(await getActiveServiceIds(pool, '2026-12-04')).toEqual(['HOL']); // holiday Friday
    expect(await getActiveServiceIds(pool, '2026-12-05')).toEqual(['SAT']); // Saturday
    expect(await getActiveServiceIds(pool, '2027-01-04')).toEqual([]); // after the timetable ends
  });

  it('finds all trips of route 3 across both of its route IDs', async () => {
    const trips = await getTripsForRoute(pool, '3', '2026-12-03');
    expect(trips.map((t) => t.tripId)).toEqual(['T1', 'T2']);
    expect(trips[0]?.startTime).toBe(serviceDayStart('2026-12-03') + 8 * 3600);
  });

  it("finds yesterday's after-midnight trip as running at 1:20 a.m.", async () => {
    // 1:20 a.m. Friday Dec 4 in Calgary = 07:20 UTC (Alberta is UTC-6 all year now).
    const at = Date.parse('2026-12-04T07:20:00Z') / 1000;
    const running = await getTripsActiveAt(pool, at);
    expect(running.map((t) => [t.tripId, t.serviceDate])).toEqual([['T2', '2026-12-03']]);
  });

  it('looks up routes for live trip IDs and ignores unknown ones', async () => {
    const routes = await getRoutesForTrips(pool, ['T1', 'T4', 'not-a-trip']);
    expect(routes.get('T1')).toEqual({
      routeId: '3-20800',
      routeShortName: '3',
      routeType: 3,
      headsign: 'Downtown',
      blockId: null,
    });
    expect(routes.get('T4')?.routeType).toBe(0); // CTrain
    expect(routes.has('not-a-trip')).toBe(false);
  });

  it("lists a stop's departures, including after-midnight trips from yesterday's service", async () => {
    const serviceDays = createServiceDays(pool);
    const departures = async (stopId: string, fromUtc: string, toUtc: string) => {
      const from = Date.parse(fromUtc) / 1000;
      const to = Date.parse(toUtc) / 1000;
      const days = await serviceDays(from);
      return (await getScheduledDepartures(pool, stopId, days, from, to)).map((d) => [
        d.tripId,
        d.routeShortName,
        d.departsAt,
      ]);
    };

    // Thursday Dec 3, 7:30-9:00 a.m. Calgary (13:30-15:00 UTC): T1 leaves S1 at 8:00.
    expect(await departures('S1', '2026-12-03T13:30:00Z', '2026-12-03T15:00:00Z')).toEqual([
      ['T1', '3', serviceDayStart('2026-12-03') + 8 * 3600],
    ]);
    // S2 is the last stop of T1: nobody can board there, so it's not a departure.
    expect(await departures('S2', '2026-12-03T13:30:00Z', '2026-12-03T15:00:00Z')).toEqual([]);
    // Friday Dec 4, 1:00-1:30 a.m.: T2 ("25:10:00" on Thursday's service) leaves S1.
    expect(await departures('S1', '2026-12-04T07:00:00Z', '2026-12-04T07:30:00Z')).toEqual([
      ['T2', '3', serviceDayStart('2026-12-03') + 25 * 3600 + 10 * 60],
    ]);
  });

  it('lists each route number once, sorted numerically', async () => {
    const routes = await createCatalog(pool).listRoutes();
    expect(routes.map((r) => [r.shortName, r.routeType])).toEqual([
      ['3', 3],
      ['201', 0],
    ]);
  });

  it('finds stops by name or by the number on the sign', async () => {
    const catalog = createCatalog(pool);
    expect((await catalog.searchStops('second')).map((s) => s.stopId)).toEqual(['S2']);
    expect((await catalog.searchStops('1700')).map((s) => s.stopId)).toEqual(['S3']);
    expect(await catalog.getStop('S1')).toMatchObject({ name: 'First St', lat: 51.05 });
    expect(await catalog.getStop('nope')).toBeNull();
  });

  it('treats % in a search as a normal character, not a wildcard', async () => {
    const catalog = createCatalog(pool);
    expect((await catalog.searchStops('50%')).map((s) => s.stopId)).toEqual(['S3']);
    expect(await catalog.searchStops('%%')).toEqual([]);
  });

  it('keeps the old timetable when a new import fails', async () => {
    const broken = writeZip(dir, 'broken.zip', {
      ...FEED,
      'stop_times.txt':
        'trip_id,arrival_time,departure_time,stop_id,stop_sequence\nT1,8 oclock,,S1,1',
    });

    await expect(importGtfsZip(pool, broken)).rejects.toThrow(/stop_times.txt line 2/);

    const { rows } = await pool.query('SELECT count(*)::int AS n FROM gtfs_stop_times');
    expect(rows[0].n).toBe(8);
  });

  it('refuses a zip without stop_times.txt', async () => {
    const { 'stop_times.txt': _omit, ...incomplete } = FEED;
    await expect(importGtfsZip(pool, writeZip(dir, 'incomplete.zip', incomplete))).rejects.toThrow(
      /missing required file stop_times.txt/,
    );
  });
});
