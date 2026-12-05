import { describe, expect, it } from 'vitest';
import type { StopTimePrediction, TripUpdate } from '@transitpulse/shared';
import { arrivingStops } from './recorder.js';

const NOW = 1_000_000;

const stop = (
  stopSequence: number,
  arrivalTime: number | null,
  skipped = false,
): StopTimePrediction => ({
  stopId: `S${stopSequence}`,
  stopSequence,
  arrivalTime,
  departureTime: null,
  skipped,
});

const trip = (tripId: string, stops: StopTimePrediction[], canceled = false): TripUpdate => ({
  tripId,
  routeId: null,
  vehicleId: null,
  canceled,
  stopTimeUpdates: stops,
});

describe('arrivingStops', () => {
  it('keeps stops the bus is reaching now or just passed, not ones further ahead', () => {
    const result = arrivingStops(
      [
        trip('T1', [
          stop(1, NOW - 20 * 60), // passed too long ago
          stop(2, NOW - 120), // just passed
          stop(3, NOW + 45), // arriving now
          stop(4, NOW + 600), // 10 minutes away: prediction may still change
        ]),
      ],
      NOW,
    );
    expect(result.map((s) => s.stopSequence)).toEqual([2, 3]);
  });

  it('ignores cancelled trips, skipped stops and unknown times', () => {
    const result = arrivingStops(
      [trip('T1', [stop(1, NOW)], true), trip('T2', [stop(1, NOW, true), stop(2, null)])],
      NOW,
    );
    expect(result).toEqual([]);
  });

  it('ignores a stop with only a departure time (the first stop: "now", not a prediction)', () => {
    const firstStop: StopTimePrediction = { ...stop(1, null), departureTime: NOW };
    expect(arrivingStops([trip('T1', [firstStop, stop(2, NOW)])], NOW)).toEqual([
      { tripId: 'T1', stopSequence: 2, predicted: NOW },
    ]);
  });
});
