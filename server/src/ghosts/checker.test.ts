import { describe, expect, it, vi } from 'vitest';
import type { VehiclesSnapshot } from '@transitpulse/shared';
import type { ScheduledTrip } from '../gtfs/schedule.js';
import { createGhostChecker, MAX_FEED_AGE_SECONDS } from './checker.js';
import { GhostDetector } from './detector.js';
import type { PathPoint } from './position.js';

const FEED_TIME = 1_800_000_000;

const ghostTrip: ScheduledTrip = {
  tripId: 'G1',
  routeId: '6-1',
  routeShortName: '6',
  headsign: 'Killarney',
  directionId: 0,
  blockId: 'B9',
  routeType: 3,
  serviceDate: '2026-12-04',
  startTime: FEED_TIME - 1200,
  endTime: FEED_TIME + 1200,
};

const emptyVehicles: VehiclesSnapshot = {
  feedTimestamp: FEED_TIME,
  fetchedAt: FEED_TIME,
  data: [],
};

const path: PathPoint[] = [
  { time: FEED_TIME - 100, lat: 51.0, lon: -114.0 },
  { time: FEED_TIME + 100, lat: 51.2, lon: -114.0 },
];

function makeChecker() {
  // Zero grace so a single check is enough to produce a ghost in these tests.
  const detector = new GhostDetector({
    missingGraceSeconds: 0,
    signalGapSeconds: 0,
    endWindowSeconds: 0,
  });
  const getScheduled = vi.fn(async () => [ghostTrip]);
  const getPaths = vi.fn(async () => new Map([['G1', path]]));
  const check = createGhostChecker({ db: {} as never, detector, getScheduled, getPaths });
  return { check, getScheduled, getPaths };
}

describe('createGhostChecker', () => {
  it('reports ghosts with where they should be on the map', async () => {
    const { check } = makeChecker();

    const result = await check(emptyVehicles, new Set(), FEED_TIME + 45);

    expect(result?.scheduled).toEqual([ghostTrip]);
    expect(result?.report.ghosts).toEqual([
      {
        tripId: 'G1',
        routeShortName: '6',
        headsign: 'Killarney',
        startTime: ghostTrip.startTime,
        endTime: ghostTrip.endTime,
        missingSince: FEED_TIME,
        expectedLat: expect.closeTo(51.1, 6), // halfway between the two stops
        expectedLon: expect.closeTo(-114.0, 6),
      },
    ]);
  });

  it("asks the timetable about the feed's time, not the wall clock", async () => {
    const { check, getScheduled } = makeChecker();
    await check(emptyVehicles, new Set(), FEED_TIME + 50);
    expect(getScheduled).toHaveBeenCalledWith(expect.anything(), FEED_TIME);
  });

  it('skips the check when the feed is too old to trust', async () => {
    const { check, getScheduled } = makeChecker();

    const result = await check(emptyVehicles, new Set(), FEED_TIME + MAX_FEED_AGE_SECONDS + 1);

    expect(result).toBeNull();
    expect(getScheduled).not.toHaveBeenCalled();
  });

  it('passes cancellations through to the detector', async () => {
    const { check } = makeChecker();
    const result = await check(emptyVehicles, new Set(['G1']), FEED_TIME);
    expect(result?.report).toMatchObject({ canceled: 1, ghosts: [] });
  });
});
