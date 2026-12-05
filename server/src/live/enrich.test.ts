import { describe, expect, it, vi } from 'vitest';
import type { VehiclePosition } from '@transitpulse/shared';
import type { TripRoute } from '../gtfs/schedule.js';
import { VehicleEnricher } from './enrich.js';

const vehicle = (vehicleId: string, tripId: string | null): VehiclePosition => ({
  vehicleId,
  tripId,
  routeId: null,
  lat: 51,
  lon: -114,
  bearing: null,
  timestamp: 1000,
});

const ROUTE_3: TripRoute = {
  routeId: '3-20800',
  routeShortName: '3',
  routeType: 3,
  headsign: 'Downtown',
  blockId: 'B1',
};

function fakeLookup(known: Record<string, TripRoute>) {
  return vi.fn(async (tripIds: string[]) => {
    return new Map(tripIds.flatMap((id) => (known[id] ? [[id, known[id]] as const] : [])));
  });
}

describe('VehicleEnricher', () => {
  it('adds route details from the timetable', async () => {
    const enricher = new VehicleEnricher(fakeLookup({ T1: ROUTE_3 }));

    const [bus] = await enricher.enrich([vehicle('bus-1', 'T1')]);

    expect(bus).toMatchObject({
      vehicleId: 'bus-1',
      routeId: '3-20800',
      routeShortName: '3',
      routeType: 3,
      headsign: 'Downtown',
    });
  });

  it('leaves route fields empty for unknown trips and vehicles without a trip', async () => {
    const enricher = new VehicleEnricher(fakeLookup({}));

    const result = await enricher.enrich([vehicle('a', 'mystery'), vehicle('b', null)]);

    expect(result.map((v) => v.routeShortName)).toEqual([null, null]);
  });

  it('only asks the database about trips it has not seen before', async () => {
    const lookup = fakeLookup({ T1: ROUTE_3 });
    const enricher = new VehicleEnricher(lookup);

    await enricher.enrich([vehicle('bus-1', 'T1'), vehicle('bus-2', 'unknown')]);
    await enricher.enrich([vehicle('bus-1', 'T1'), vehicle('bus-2', 'unknown')]); // 30 s later
    await enricher.enrich([vehicle('bus-3', 'T2')]);

    expect(lookup).toHaveBeenCalledTimes(2);
    expect(lookup).toHaveBeenNthCalledWith(1, ['T1', 'unknown']);
    expect(lookup).toHaveBeenNthCalledWith(2, ['T2']);
  });

  it('asks again after clear() (new timetable imported)', async () => {
    const lookup = fakeLookup({ T1: ROUTE_3 });
    const enricher = new VehicleEnricher(lookup);

    await enricher.enrich([vehicle('bus-1', 'T1')]);
    enricher.clear();
    await enricher.enrich([vehicle('bus-1', 'T1')]);

    expect(lookup).toHaveBeenCalledTimes(2);
  });
});
