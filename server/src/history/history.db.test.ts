import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { TripUpdate } from '@transitpulse/shared';
import { createTestDb, TEST_DATABASE_URL } from '../db/testDb.js';
import type { ScheduledTrip } from '../gtfs/schedule.js';
import { serviceDayStart } from '../gtfs/time.js';
import { createHistoryRecorder } from './recorder.js';
import { createReliability } from './stats.js';

/*
 * Recording and adding up reliability history against a real Postgres.
 * A tiny timetable is inserted by hand: route 3 (bus) with a morning trip T1
 * and an after-midnight trip T2, and CTrain route 201 with trip R1.
 */

// Wednesday Dec 2, 2026 in Calgary.
const WED = '2026-12-02';
const WED_START = serviceDayStart(WED);
const at = (date: string, hh: number, mm: number) => serviceDayStart(date) + hh * 3600 + mm * 60;

const update = (tripId: string, stops: [number, number][]): TripUpdate => ({
  tripId,
  routeId: null,
  vehicleId: null,
  canceled: false,
  stopTimeUpdates: stops.map(([stopSequence, time]) => ({
    stopId: null,
    stopSequence,
    arrivalTime: time,
    departureTime: null,
    skipped: false,
  })),
});

describe.skipIf(!TEST_DATABASE_URL)('reliability history (Postgres)', () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = await createTestDb('test_history');
    await pool.query(`
      INSERT INTO gtfs_routes (route_id, short_name, route_type) VALUES ('3-1', '3', 3), ('201-1', '201', 0);
      INSERT INTO gtfs_calendar VALUES ('WK', true, true, true, true, true, true, true, '2026-11-30', '2026-12-31');
      INSERT INTO gtfs_trips (trip_id, route_id, service_id) VALUES ('T1', '3-1', 'WK'), ('T2', '3-1', 'WK'), ('R1', '201-1', 'WK');
      INSERT INTO gtfs_stops (stop_id, name, lat, lon) VALUES ('A', 'A', 51, -114), ('B', 'B', 51, -114);
      INSERT INTO gtfs_stop_times (trip_id, stop_sequence, stop_id, arrival_secs, departure_secs) VALUES
        ('T1', 1, 'A', 8*3600, 8*3600), ('T1', 2, 'B', 8*3600 + 600, 8*3600 + 600),
        ('T2', 1, 'A', 25*3600, 25*3600),
        ('R1', 1, 'A', 8*3600, 8*3600);
    `);
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE stop_arrivals, trip_outcomes');
  });

  afterAll(async () => {
    await pool?.end();
  });

  const arrivals = async () =>
    (
      await pool.query(
        `SELECT service_date::text, trip_id, stop_sequence, stop_id, route_short_name,
                extract(epoch FROM scheduled_at)::int AS scheduled, delay_seconds
         FROM stop_arrivals ORDER BY trip_id, stop_sequence`,
      )
    ).rows;

  describe('recordArrivals', () => {
    it('saves how late the bus was at the stop it is reaching', async () => {
      const recorder = createHistoryRecorder(pool);
      const now = at(WED, 8, 10);

      // Stop 2 is due at 8:10 and predicted at 8:12; stop 1 was long ago.
      const saved = await recorder.recordArrivals([update('T1', [[2, now + 40]])], now);

      expect(saved).toBe(1);
      expect(await arrivals()).toEqual([
        {
          service_date: WED,
          trip_id: 'T1',
          stop_sequence: 2,
          stop_id: 'B',
          route_short_name: '3',
          scheduled: WED_START + 8 * 3600 + 600,
          delay_seconds: 40,
        },
      ]);
    });

    it('keeps the latest prediction, and ignores an older one that arrives late', async () => {
      const recorder = createHistoryRecorder(pool);
      const now = at(WED, 8, 10);
      await recorder.recordArrivals([update('T1', [[2, now + 30]])], now);
      await recorder.recordArrivals([update('T1', [[2, now + 50]])], now + 30);
      await recorder.recordArrivals([update('T1', [[2, now + 10]])], now - 30); // stale

      expect((await arrivals())[0]?.delay_seconds).toBe(50);
    });

    it("puts an after-midnight trip on the previous day's service", async () => {
      const recorder = createHistoryRecorder(pool);
      // 1:00 a.m. Thursday = "25:00" on Wednesday's service.
      const now = at(WED, 25, 0);
      await recorder.recordArrivals([update('T2', [[1, now - 60]])], now);

      expect(await arrivals()).toMatchObject([
        { service_date: WED, trip_id: 'T2', delay_seconds: -60 },
      ]);
    });

    it('skips CTrains and unbelievable delays', async () => {
      const recorder = createHistoryRecorder(pool);
      const now = at(WED, 8, 0);
      // R1 is a train. T1 stop 1 at 8:00 "predicted" for 8:00 the day before is nonsense.
      await recorder.recordArrivals([update('R1', [[1, now]])], now);
      await recorder.recordArrivals([update('T1', [[1, now - 3 * 3600]])], now);
      expect(await arrivals()).toEqual([]);
    });
  });

  describe('recordTripChecks', () => {
    const trip = (tripId: string, routeType = 3): ScheduledTrip => ({
      tripId,
      routeId: '3-1',
      routeShortName: '3',
      headsign: null,
      directionId: 0,
      blockId: null,
      routeType,
      serviceDate: WED,
      startTime: at(WED, 8, 0),
      endTime: at(WED, 8, 10),
    });

    it('remembers a trip was a ghost even after its bus shows up', async () => {
      const recorder = createHistoryRecorder(pool);
      await recorder.recordTripChecks([trip('T1'), trip('R1', 0)], new Set(['T1']), new Set(), 100);
      await recorder.recordTripChecks([trip('T1')], new Set(), new Set(), 130);

      const { rows } = await pool.query(
        `SELECT trip_id, was_ghost, was_canceled,
                extract(epoch FROM first_checked_at)::int AS first,
                extract(epoch FROM last_checked_at)::int AS last
         FROM trip_outcomes`,
      );
      // R1 is a CTrain: not checked for ghosts, so not recorded.
      expect(rows).toEqual([
        { trip_id: 'T1', was_ghost: true, was_canceled: false, first: 100, last: 130 },
      ]);
    });
  });

  describe('stats', () => {
    /** Insert finished history directly, to test the adding-up on its own. */
    async function seed() {
      // Wednesday 8 a.m. on route 3: delays of 0, 2 min, 10 min (late) and -2 min (early).
      for (const [i, delay] of [0, 120, 600, -120].entries()) {
        await pool.query(
          `INSERT INTO stop_arrivals VALUES ($1, 'T1', $2, 'A', '3', to_timestamp($3), $4, to_timestamp($3))`,
          [WED, i + 1, at(WED, 8, i), delay],
        );
      }
      // Wednesday 5 p.m. on route 3: one on-time arrival.
      await pool.query(
        `INSERT INTO stop_arrivals VALUES ($1, 'T9', 1, 'A', '3', to_timestamp($2), 30, to_timestamp($2))`,
        [WED, at(WED, 17, 0)],
      );
      // Route 72: one arrival, and 4 checked trips of which 1 ghost and 1 cancelled.
      await pool.query(
        `INSERT INTO stop_arrivals VALUES ($1, 'X1', 1, 'A', '72', to_timestamp($2), 0, to_timestamp($2))`,
        [WED, at(WED, 9, 0)],
      );
      for (const [i, ghost, canceled] of [
        [1, true, false],
        [2, false, true],
        [3, false, false],
        [4, false, false],
      ] as const) {
        await pool.query(
          `INSERT INTO trip_outcomes VALUES ($1, $2, '72', to_timestamp($3), $4, $5, now(), now())`,
          [WED, `X${i}`, at(WED, 9, 0), ghost, canceled],
        );
      }
    }

    const NOW = at(WED, 23, 0);

    it('gives each route its overall numbers', async () => {
      await seed();
      const overview = await createReliability(pool).overview(28, NOW);

      expect(overview.days).toBe(28);
      expect(overview.routes).toEqual([
        {
          route: '3',
          arrivals: 5,
          onTimePct: 60, // 0, 120 and 30 s; 600 is late and -120 is early
          earlyPct: 20,
          latePct: 20,
          avgDelaySeconds: 126, // (0 + 120 + 600 - 120 + 30) / 5
          tripsChecked: 0,
          ghostTrips: 0,
          ghostPct: null,
          canceledTrips: 0,
        },
        {
          route: '72',
          arrivals: 1,
          onTimePct: 100,
          earlyPct: 0,
          latePct: 0,
          avgDelaySeconds: 0,
          tripsChecked: 4,
          ghostTrips: 1,
          ghostPct: 25,
          canceledTrips: 1,
        },
      ]);
    });

    it('breaks one route down by day of week and hour, in Calgary time', async () => {
      await seed();
      const route3 = await createReliability(pool).forRoute('3', 28, NOW);

      expect(route3.overall.arrivals).toBe(5);
      expect(route3.cells.map((c) => [c.dayOfWeek, c.hour, c.arrivals, c.onTimePct])).toEqual([
        [3, 8, 4, 50], // Wednesday 8 a.m.
        [3, 17, 1, 100], // Wednesday 5 p.m.
      ]);
    });

    it('only counts the chosen period', async () => {
      await seed();
      const tooShort = await createReliability(pool).overview(1, at(WED, 8, 30) + 2 * 86_400);
      expect(tooShort.routes).toEqual([]);
    });

    it('gives routes their numbers at one hour, on weekdays or weekends', async () => {
      await seed();
      const reliability = createReliability(pool);

      const weekday8am = await reliability.atHour(['3', '72', '999'], 8, 'weekday', 28, NOW);
      expect(weekday8am.map((r) => [r.route, r.stats.arrivals, r.stats.onTimePct])).toEqual([
        ['3', 4, 50],
        ['72', 0, null], // route 72's history is at 9 a.m.
        ['999', 0, null], // no history at all
      ]);

      const weekend8am = await reliability.atHour(['3'], 8, 'weekend', 28, NOW);
      expect(weekend8am[0]?.stats.arrivals).toBe(0); // all of it was on a Wednesday
    });

    it('returns empty numbers for a route with no history', async () => {
      const route = await createReliability(pool).forRoute('999', 28, NOW);
      expect(route.overall).toMatchObject({ arrivals: 0, onTimePct: null, avgDelaySeconds: null });
      expect(route.cells).toEqual([]);
    });
  });

  it('prune deletes history older than the retention period', async () => {
    await pool.query(
      `INSERT INTO stop_arrivals VALUES ($1, 'T1', 1, 'A', '3', to_timestamp($2), 0, to_timestamp($2))`,
      [WED, at(WED, 8, 0)],
    );
    const recorder = createHistoryRecorder(pool);
    expect(await recorder.prune(at(WED, 8, 0) + 10 * 86_400, 30)).toBe(0);
    expect(await recorder.prune(at(WED, 8, 0) + 31 * 86_400, 30)).toBe(1);
  });
});
