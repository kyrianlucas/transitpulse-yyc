import { describe, expect, it, vi } from 'vitest';
import type { GhostReport, TripUpdatesSnapshot } from '@transitpulse/shared';
import type { ScheduledDeparture } from '../gtfs/schedule.js';
import { createStopArrivals, RELIABILITY_DAYS, type StopArrivalsDeps } from './service.js';

// Saturday Dec 5, 2026, 9:30 p.m. in Calgary.
const NOW = Date.parse('2026-12-06T03:30:00Z') / 1000;

const STOP = { stopId: '9632', stopCode: '9632', name: 'EB 80 AV NE', lat: 51, lon: -114 };

const departure = (tripId: string, route: string, inSeconds: number): ScheduledDeparture => ({
  tripId,
  stopSequence: 7,
  routeShortName: route,
  routeType: 3,
  headsign: null,
  departsAt: NOW + inSeconds,
});

const tripUpdates: TripUpdatesSnapshot = {
  feedTimestamp: NOW - 40,
  fetchedAt: NOW - 30,
  data: [
    {
      tripId: 'T1',
      routeId: null,
      vehicleId: null,
      canceled: false,
      stopTimeUpdates: [
        {
          stopId: '9632',
          stopSequence: 7,
          arrivalTime: NOW + 400,
          departureTime: null,
          skipped: false,
        },
      ],
    },
  ],
};

const ghosts = (checkedAt: number): GhostReport => ({
  checkedAt,
  scheduled: 1,
  tracked: 0,
  covered: 0,
  canceled: 0,
  pending: 0,
  finishedEarly: 0,
  ghosts: [
    {
      tripId: 'T2',
      routeShortName: '23',
      headsign: null,
      startTime: 0,
      endTime: 0,
      missingSince: 0,
      expectedLat: null,
      expectedLon: null,
    },
  ],
});

function setup(overrides: Partial<StopArrivalsDeps> = {}) {
  let clock = NOW * 1000;
  const liveStore = {
    getTripUpdates: vi.fn(async () => tripUpdates),
    getGhosts: vi.fn(async () => ghosts(NOW - 30)),
  };
  const reliability = {
    atHour: vi.fn(async (routes: string[]) =>
      routes.map((route) => ({ route, stats: {} as never })),
    ),
  };
  const arrivals = createStopArrivals({
    db: {} as never,
    liveStore,
    catalog: { getStop: async (id) => (id === '9632' ? STOP : null) },
    reliability,
    serviceDays: async () => [],
    getDepartures: async () => [departure('T1', '3', 300), departure('T2', '23', 600)],
    now: () => clock,
    ...overrides,
  });
  return { arrivals, liveStore, reliability, tick: (ms: number) => (clock += ms) };
}

describe('createStopArrivals', () => {
  it('combines timetable, predictions and ghosts for a stop', async () => {
    const { arrivals } = setup();

    const result = await arrivals.forStop('9632');

    expect(result?.stop).toEqual(STOP);
    expect(result?.predictionsFeedTimestamp).toBe(NOW - 40);
    expect(
      result?.arrivals.map((a) => [a.tripId, a.status, a.delaySeconds, a.noBusTracked]),
    ).toEqual([
      ['T1', 'live', 100, false],
      ['T2', 'scheduled', null, true],
    ]);
  });

  it('asks for reliability of these routes at this hour on this kind of day', async () => {
    const { arrivals, reliability } = setup();

    const result = await arrivals.forStop('9632');

    expect(reliability.atHour).toHaveBeenCalledWith(
      ['3', '23'],
      21,
      'weekend',
      RELIABILITY_DAYS,
      NOW,
    );
    expect(result?.reliability).toMatchObject({ hour: 21, dayType: 'weekend' });
  });

  it('returns null for an unknown stop', async () => {
    expect(await setup().arrivals.forStop('nope')).toBeNull();
  });

  it('ignores a ghost report that is too old (worker stopped)', async () => {
    const { arrivals } = setup({
      liveStore: {
        getTripUpdates: async () => tripUpdates,
        getGhosts: async () => ghosts(NOW - 3600),
      },
    });
    const result = await arrivals.forStop('9632');
    expect(result?.arrivals.some((a) => a.noBusTracked)).toBe(false);
  });

  it('reuses the parsed predictions for 15 seconds', async () => {
    const { arrivals, liveStore, tick } = setup();
    await arrivals.forStop('9632');
    tick(10_000);
    await arrivals.forStop('9632');
    expect(liveStore.getTripUpdates).toHaveBeenCalledTimes(1);
    tick(10_000);
    await arrivals.forStop('9632');
    expect(liveStore.getTripUpdates).toHaveBeenCalledTimes(2);
  });

  it('still shows the timetable when there are no predictions at all', async () => {
    const { arrivals } = setup({
      liveStore: { getTripUpdates: async () => null, getGhosts: async () => null },
    });
    const result = await arrivals.forStop('9632');
    expect(result?.predictionsFeedTimestamp).toBeNull();
    expect(result?.arrivals.map((a) => a.status)).toEqual(['scheduled', 'scheduled']);
  });
});
