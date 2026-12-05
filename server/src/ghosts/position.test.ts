import { describe, expect, it } from 'vitest';
import { expectedPosition, type PathPoint } from './position.js';

const path: PathPoint[] = [
  { time: 1000, lat: 51.0, lon: -114.0 },
  { time: 1240, lat: 51.1, lon: -114.0 }, // 4 minutes later, 0.1° north
  { time: 1300, lat: 51.1, lon: -114.2 },
];

describe('expectedPosition', () => {
  it('puts the bus halfway when half the time between two stops has passed', () => {
    const pos = expectedPosition(path, 1120);
    expect(pos?.lat).toBeCloseTo(51.05, 6);
    expect(pos?.lon).toBeCloseTo(-114.0, 6);
  });

  it('is exactly at a stop at its scheduled time', () => {
    expect(expectedPosition(path, 1240)).toEqual({ lat: 51.1, lon: -114.0 });
  });

  it('uses the first stop before the trip starts and the last stop after it ends', () => {
    expect(expectedPosition(path, 500)).toEqual({ lat: 51.0, lon: -114.0 });
    expect(expectedPosition(path, 9999)).toEqual({ lat: 51.1, lon: -114.2 });
  });

  it('handles two stops with the same time (no dividing by zero)', () => {
    const sameTime: PathPoint[] = [
      { time: 1000, lat: 51, lon: -114 },
      { time: 1000, lat: 52, lon: -115 },
    ];
    expect(expectedPosition(sameTime, 1000)).toEqual({ lat: 51, lon: -114 });
  });

  it('returns null for a trip with no stops', () => {
    expect(expectedPosition([], 1000)).toBeNull();
  });
});
