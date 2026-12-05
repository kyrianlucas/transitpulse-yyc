import { describe, expect, it, vi } from 'vitest';
import type { FeedUpdate, GhostReport, TripUpdate, VehiclePosition } from '@transitpulse/shared';
import type { GhostChecker } from '../ghosts/checker.js';
import type { ScheduledTrip } from '../gtfs/schedule.js';
import { VehicleEnricher } from './enrich.js';
import { createUpdateHandler, type UpdateHandlerDeps } from './handleUpdate.js';
import { memoryKeyValue } from './keyValue.js';
import { createLiveStore } from './liveStore.js';

const bus: VehiclePosition = {
  vehicleId: 'bus-1',
  tripId: 'T1',
  routeId: null,
  lat: 51,
  lon: -114,
  bearing: null,
  timestamp: 1000,
};

const trip = (tripId: string): ScheduledTrip => ({
  tripId,
  routeId: '3-1',
  routeShortName: '3',
  headsign: null,
  directionId: 0,
  blockId: null,
  routeType: 3,
  serviceDate: '2026-12-04',
  startTime: 500,
  endTime: 2000,
});

const report: GhostReport = {
  checkedAt: 1000,
  scheduled: 2,
  tracked: 1,
  covered: 0,
  canceled: 0,
  pending: 0,
  finishedEarly: 0,
  ghosts: [
    {
      tripId: 'T2',
      routeShortName: '3',
      headsign: null,
      startTime: 500,
      endTime: 2000,
      missingSince: 600,
      expectedLat: null,
      expectedLon: null,
    },
  ],
};

const tripUpdate = (tripId: string, canceled: boolean): TripUpdate => ({
  tripId,
  routeId: null,
  vehicleId: null,
  canceled,
  stopTimeUpdates: [],
});

function setup(extra: Partial<UpdateHandlerDeps> = {}) {
  const store = createLiveStore(memoryKeyValue().store);
  const enricher = new VehicleEnricher(async () => new Map());
  const handle = createUpdateHandler({ store, enricher, wallClock: () => 1030, ...extra });
  return { store, handle };
}

const vehicles: FeedUpdate = {
  kind: 'vehiclePositions',
  feedTimestamp: 1000,
  fetchedAt: 1010,
  data: [bus],
};

describe('createUpdateHandler', () => {
  it('runs the ghost check after each vehicle update and saves the report', async () => {
    const checkGhosts = vi.fn<GhostChecker>(async () => ({ report, scheduled: [] }));
    const { store, handle } = setup({ checkGhosts });

    const summary = await handle(vehicles);

    expect(summary).toContain('1 ghost(s) of 2 scheduled buses');
    expect(await store.getGhosts()).toEqual(report);
    expect(checkGhosts).toHaveBeenCalledWith(
      expect.objectContaining({ feedTimestamp: 1000 }),
      new Set(),
      1030,
    );
  });

  it('tells the ghost check which trips the trip-updates feed cancelled', async () => {
    const checkGhosts = vi.fn<GhostChecker>(async () => ({ report, scheduled: [] }));
    const { handle } = setup({ checkGhosts });

    await handle({
      kind: 'tripUpdates',
      feedTimestamp: 990,
      fetchedAt: 995,
      data: [tripUpdate('T7', true), tripUpdate('T8', false)],
    });
    await handle(vehicles);

    expect(checkGhosts.mock.calls[0]?.[1]).toEqual(new Set(['T7']));
  });

  it('keeps the old ghost report when the check is skipped', async () => {
    const { store, handle } = setup({ checkGhosts: async () => null });

    const summary = await handle(vehicles);

    expect(summary).toContain('ghost check skipped');
    expect(await store.getGhosts()).toBeNull();
  });

  it('writes reliability history: trip outcomes after a ghost check, arrivals from trip updates', async () => {
    const history = {
      recordTripChecks: vi.fn(async () => {}),
      recordArrivals: vi.fn(async () => 42),
    };
    const scheduled = [trip('T1'), trip('T2')];
    const { handle } = setup({
      history,
      checkGhosts: async () => ({ report, scheduled }),
    });

    const tuSummary = await handle({
      kind: 'tripUpdates',
      feedTimestamp: 990,
      fetchedAt: 995,
      data: [tripUpdate('T9', true)],
    });
    await handle(vehicles);

    expect(tuSummary).toContain('42 stop arrivals recorded');
    expect(history.recordArrivals).toHaveBeenCalledWith([tripUpdate('T9', true)], 990);
    expect(history.recordTripChecks).toHaveBeenCalledWith(
      scheduled,
      new Set(['T2']), // the ghost
      new Set(['T9']), // the cancellation
      1000,
    );
  });
});
