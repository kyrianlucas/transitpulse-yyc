import { describe, expect, it, vi } from 'vitest';
import type { GhostReport, VehiclePosition } from '@transitpulse/shared';
import type { GhostChecker } from '../ghosts/checker.js';
import { VehicleEnricher } from './enrich.js';
import { createUpdateHandler } from './handleUpdate.js';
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

const report: GhostReport = {
  checkedAt: 1000,
  scheduled: 2,
  tracked: 1,
  covered: 0,
  canceled: 0,
  pending: 0,
  finishedEarly: 0,
  ghosts: [],
};

function setup(checkGhosts?: GhostChecker) {
  const store = createLiveStore(memoryKeyValue().store);
  const enricher = new VehicleEnricher(async () => new Map());
  const handle = createUpdateHandler(store, enricher, checkGhosts, () => 1030);
  return { store, handle };
}

describe('createUpdateHandler', () => {
  it('runs the ghost check after each vehicle update and saves the report', async () => {
    const checkGhosts = vi.fn<GhostChecker>(async () => report);
    const { store, handle } = setup(checkGhosts);

    const summary = await handle({
      kind: 'vehiclePositions',
      feedTimestamp: 1000,
      fetchedAt: 1010,
      data: [bus],
    });

    expect(summary).toContain('0 ghost(s) of 2 scheduled buses');
    expect(await store.getGhosts()).toEqual(report);
    expect(checkGhosts).toHaveBeenCalledWith(
      expect.objectContaining({ feedTimestamp: 1000 }),
      new Set(),
      1030,
    );
  });

  it('tells the ghost check which trips the trip-updates feed cancelled', async () => {
    const checkGhosts = vi.fn<GhostChecker>(async () => report);
    const { handle } = setup(checkGhosts);

    await handle({
      kind: 'tripUpdates',
      feedTimestamp: 990,
      fetchedAt: 995,
      data: [
        { tripId: 'T7', routeId: null, vehicleId: null, canceled: true, stopTimeUpdates: [] },
        { tripId: 'T8', routeId: null, vehicleId: null, canceled: false, stopTimeUpdates: [] },
      ],
    });
    await handle({ kind: 'vehiclePositions', feedTimestamp: 1000, fetchedAt: 1010, data: [bus] });

    expect(checkGhosts.mock.calls[0]?.[1]).toEqual(new Set(['T7']));
  });

  it('keeps the old ghost report when the check is skipped', async () => {
    const { store, handle } = setup(async () => null);

    const summary = await handle({
      kind: 'vehiclePositions',
      feedTimestamp: 1000,
      fetchedAt: 1010,
      data: [bus],
    });

    expect(summary).toContain('ghost check skipped');
    expect(await store.getGhosts()).toBeNull();
  });
});
