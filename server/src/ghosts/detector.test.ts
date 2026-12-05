import { describe, expect, it } from 'vitest';
import type { LiveVehicle } from '@transitpulse/shared';
import type { ScheduledTrip } from '../gtfs/schedule.js';
import { GhostDetector, type DetectorInput } from './detector.js';

const MIN = 60;
const T0 = 1_800_000_000; // an arbitrary "now" for the start of each test

function trip(tripId: string, overrides: Partial<ScheduledTrip> = {}): ScheduledTrip {
  return {
    tripId,
    routeId: '3-1',
    routeShortName: '3',
    headsign: 'Downtown',
    directionId: 0,
    blockId: `block-${tripId}`,
    routeType: 3,
    serviceDate: '2026-12-04',
    startTime: T0 - 10 * MIN,
    endTime: T0 + 40 * MIN,
    ...overrides,
  };
}

function bus(tripId: string, blockId: string | null = `block-${tripId}`): LiveVehicle {
  return {
    vehicleId: `bus-${tripId}`,
    tripId,
    routeId: '3-1',
    lat: 51,
    lon: -114,
    bearing: null,
    timestamp: T0,
    routeShortName: '3',
    routeType: 3,
    headsign: null,
    blockId,
  };
}

function input(
  now: number,
  scheduled: ScheduledTrip[],
  vehicles: LiveVehicle[] = [],
  canceled: string[] = [],
): DetectorInput {
  return { now, scheduled, vehicles, canceledTripIds: new Set(canceled) };
}

/** Run the detector every 30 s from `from` to `to`, like the worker does. */
function runFor(
  detector: GhostDetector,
  from: number,
  to: number,
  make: (now: number) => DetectorInput,
) {
  let last = detector.check(make(from));
  for (let now = from + 30; now <= to; now += 30) last = detector.check(make(now));
  return last;
}

describe('GhostDetector', () => {
  it('counts a trip with a bus on it as tracked', () => {
    const result = new GhostDetector().check(input(T0, [trip('A')], [bus('A')]));
    expect(result).toMatchObject({ scheduled: 1, tracked: 1, ghosts: [] });
  });

  it('waits a few minutes before calling a missing trip a ghost', () => {
    const detector = new GhostDetector();

    const early = runFor(detector, T0, T0 + 4 * MIN, (now) => input(now, [trip('A')]));
    expect(early).toMatchObject({ pending: 1, ghosts: [] });

    const later = runFor(detector, T0 + 4.5 * MIN, T0 + 5 * MIN, (now) => input(now, [trip('A')]));
    expect(later.ghosts.map((g) => g.trip.tripId)).toEqual(['A']);
    expect(later.ghosts[0]?.missingSince).toBe(T0);
  });

  it('never calls a cancelled trip a ghost', () => {
    const detector = new GhostDetector();
    const result = runFor(detector, T0, T0 + 20 * MIN, (now) => input(now, [trip('A')], [], ['A']));
    expect(result).toMatchObject({ canceled: 1, ghosts: [] });
  });

  it('treats a trip as covered while its bus is still finishing the previous trip of the block', () => {
    // Trip B should have started, but the bus that runs it is still on trip A (running late).
    const detector = new GhostDetector();
    const result = runFor(detector, T0, T0 + 20 * MIN, (now) =>
      input(now, [trip('B', { blockId: 'block-7' })], [bus('A', 'block-7')]),
    );
    expect(result).toMatchObject({ covered: 1, ghosts: [] });
  });

  it('ignores CTrains, because the live feed has no train positions', () => {
    const detector = new GhostDetector();
    const result = runFor(detector, T0, T0 + 20 * MIN, (now) =>
      input(now, [trip('RED', { routeType: 0 })]),
    );
    expect(result).toMatchObject({ scheduled: 0, ghosts: [] });
  });

  it('rides out a short GPS gap without flagging anything', () => {
    const detector = new GhostDetector();
    detector.check(input(T0, [trip('A')], [bus('A')]));

    // The bus vanishes for 2 minutes...
    const gap = runFor(detector, T0 + 30, T0 + 2 * MIN, (now) => input(now, [trip('A')]));
    expect(gap).toMatchObject({ pending: 1, ghosts: [] });

    // ...and comes back.
    expect(detector.check(input(T0 + 150, [trip('A')], [bus('A')]))).toMatchObject({ tracked: 1 });
  });

  it('does not flag a bus that dropped out near the end of its trip', () => {
    const detector = new GhostDetector();
    const ending = trip('A', { endTime: T0 + 8 * MIN });
    detector.check(input(T0, [ending], [bus('A')]));

    const result = runFor(detector, T0 + 30, T0 + 7 * MIN, (now) => input(now, [ending]));

    expect(result).toMatchObject({ finishedEarly: 1, ghosts: [] });
  });

  it('flags a bus that disappeared mid-trip and stayed gone', () => {
    const detector = new GhostDetector();
    detector.check(input(T0, [trip('A')], [bus('A')]));

    // Seen until T0, then gone with 40 minutes of the trip still to run.
    const result = runFor(detector, T0 + 30, T0 + 10 * MIN, (now) => input(now, [trip('A')]));

    expect(result.ghosts.map((g) => g.trip.tripId)).toEqual(['A']);
  });

  it('needs a few minutes of watching after a restart before flagging anything', () => {
    // A brand-new detector has no memory, so even a trip that started long ago gets the grace period.
    const result = new GhostDetector().check(input(T0, [trip('A', { startTime: T0 - 45 * MIN })]));
    expect(result).toMatchObject({ pending: 1, ghosts: [] });
  });

  it('puts every scheduled trip in exactly one bucket', () => {
    const detector = new GhostDetector();
    const scheduled = [
      trip('tracked'),
      trip('canceled'),
      trip('covered', { blockId: 'shared' }),
      trip('ghost'),
      trip('RED', { routeType: 0 }),
    ];
    const vehicles = [bus('tracked'), bus('earlier-trip', 'shared')];
    const result = runFor(detector, T0, T0 + 6 * MIN, (now) =>
      input(now, scheduled, vehicles, ['canceled']),
    );

    const { scheduled: total, tracked, covered, canceled, pending, finishedEarly, ghosts } = result;
    expect({
      total,
      tracked,
      covered,
      canceled,
      pending,
      finishedEarly,
      ghosts: ghosts.length,
    }).toEqual({
      total: 4, // the CTrain is skipped
      tracked: 1,
      covered: 1,
      canceled: 1,
      pending: 0,
      finishedEarly: 0,
      ghosts: 1,
    });
  });

  it('clears a ghost as soon as a bus turns up', () => {
    const detector = new GhostDetector();
    runFor(detector, T0, T0 + 6 * MIN, (now) => input(now, [trip('A')]));

    const result = detector.check(input(T0 + 6.5 * MIN, [trip('A')], [bus('A')]));

    expect(result).toMatchObject({ tracked: 1, ghosts: [] });
  });
});
