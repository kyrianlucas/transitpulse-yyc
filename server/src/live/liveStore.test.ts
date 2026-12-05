import { describe, expect, it } from 'vitest';
import type { VehiclesSnapshot } from '@transitpulse/shared';
import { memoryKeyValue } from './keyValue.js';
import { createLiveStore, LIVE_TTL_SECONDS, LIVE_UPDATES_CHANNEL } from './liveStore.js';

const snapshot: VehiclesSnapshot = {
  feedTimestamp: 1000,
  fetchedAt: 1020,
  data: [
    {
      vehicleId: 'bus-1',
      tripId: 'T1',
      routeId: '3-20800',
      lat: 51,
      lon: -114,
      bearing: null,
      timestamp: 1000,
      routeShortName: '3',
      routeType: 3,
      headsign: 'Downtown',
      blockId: null,
    },
  ],
};

describe('LiveStore', () => {
  it('returns null before anything is saved', async () => {
    const store = createLiveStore(memoryKeyValue().store);
    expect(await store.getVehicles()).toBeNull();
  });

  it('saves and loads a snapshot', async () => {
    const store = createLiveStore(memoryKeyValue().store);
    await store.saveVehicles(snapshot);
    expect(await store.getVehicles()).toEqual(snapshot);
  });

  it('announces each save on the updates channel', async () => {
    const { store: kv, published } = memoryKeyValue();
    await createLiveStore(kv).saveVehicles(snapshot);
    expect(published).toEqual([
      {
        channel: LIVE_UPDATES_CHANNEL,
        message: JSON.stringify({ kind: 'vehiclePositions', feedTimestamp: 1000 }),
      },
    ]);
  });

  it('forgets data when the worker stops saving (TTL)', async () => {
    let now = 0;
    const store = createLiveStore(memoryKeyValue(() => now).store);
    await store.saveVehicles(snapshot);

    now = (LIVE_TTL_SECONDS - 1) * 1000;
    expect(await store.getVehicles()).not.toBeNull();
    now = LIVE_TTL_SECONDS * 1000;
    expect(await store.getVehicles()).toBeNull();
  });
});
