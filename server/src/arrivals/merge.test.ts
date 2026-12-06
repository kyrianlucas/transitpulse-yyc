import { describe, expect, it } from 'vitest';
import type { TripUpdate } from '@transitpulse/shared';
import type { ScheduledDeparture } from '../gtfs/schedule.js';
import { EMPTY_PREDICTIONS, indexPredictions, mergeArrivals } from './merge.js';

const NOW = 1_000_000;

const dep = (tripId: string, departsAt: number, route = '3'): ScheduledDeparture => ({
  tripId,
  stopSequence: 5,
  routeShortName: route,
  routeType: 3,
  headsign: 'Downtown',
  departsAt,
});

const prediction = (
  tripId: string,
  arrivalTime: number | null,
  extra: Partial<TripUpdate> = {},
  skipped = false,
): TripUpdate => ({
  tripId,
  routeId: null,
  vehicleId: null,
  canceled: false,
  stopTimeUpdates: [{ stopId: 'S', stopSequence: 5, arrivalTime, departureTime: null, skipped }],
  ...extra,
});

const merge = (
  scheduled: ScheduledDeparture[],
  updates: TripUpdate[] = [],
  ghosts: string[] = [],
  limit = 10,
) => mergeArrivals(scheduled, indexPredictions(updates), new Set(ghosts), NOW, limit);

describe('mergeArrivals', () => {
  it('uses the live prediction when there is one, the timetable when not', () => {
    const result = merge([dep('A', NOW + 300), dep('B', NOW + 600)], [prediction('A', NOW + 420)]);

    expect(result).toEqual([
      expect.objectContaining({
        tripId: 'A',
        status: 'live',
        expectedAt: NOW + 420,
        delaySeconds: 120,
      }),
      expect.objectContaining({
        tripId: 'B',
        status: 'scheduled',
        expectedAt: NOW + 600,
        delaySeconds: null,
      }),
    ]);
  });

  it('sorts by when the bus is expected, not when it was scheduled', () => {
    // A is scheduled first but running 10 min late; B is on time.
    const result = merge([dep('A', NOW + 60), dep('B', NOW + 300)], [prediction('A', NOW + 660)]);
    expect(result.map((a) => a.tripId)).toEqual(['B', 'A']);
  });

  it('keeps a late bus whose scheduled time has passed, and drops buses that have left', () => {
    const result = merge(
      [dep('late', NOW - 600), dep('gone', NOW - 120), dep('now', NOW - 10)],
      [prediction('late', NOW + 120)],
    );
    expect(result.map((a) => a.tripId)).toEqual(['now', 'late']);
  });

  it('marks cancelled trips and skipped stops instead of hiding them', () => {
    const result = merge(
      [dep('C', NOW + 100), dep('S', NOW + 200)],
      [prediction('C', null, { canceled: true }), prediction('S', null, {}, true)],
    );
    expect(result.map((a) => [a.tripId, a.status])).toEqual([
      ['C', 'canceled'],
      ['S', 'skipped'],
    ]);
  });

  it('warns about trips that are ghosts right now', () => {
    const [arrival] = merge([dep('G', NOW + 100)], [], ['G']);
    expect(arrival).toMatchObject({ status: 'scheduled', noBusTracked: true });
  });

  it('ignores a prediction hours away from the timetable', () => {
    const [arrival] = merge([dep('A', NOW + 100)], [prediction('A', NOW + 100 + 5 * 3600)]);
    expect(arrival?.status).toBe('scheduled');
  });

  it('returns at most `limit` arrivals', () => {
    const many = Array.from({ length: 20 }, (_, i) => dep(`T${i}`, NOW + i * 60));
    expect(merge(many, [], [], 5)).toHaveLength(5);
    expect(mergeArrivals(many, EMPTY_PREDICTIONS, new Set(), NOW, 3)).toHaveLength(3);
  });
});
