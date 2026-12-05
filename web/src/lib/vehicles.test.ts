import { describe, expect, it } from 'vitest';
import type { LiveVehicle } from '@transitpulse/shared';
import { countByType, filterVehicles, formatAge, liveRouteNumbers } from './vehicles.js';

const v = (id: string, route: string | null, routeType: number | null = 3): LiveVehicle => ({
  vehicleId: id,
  tripId: null,
  routeId: null,
  lat: 51,
  lon: -114,
  bearing: null,
  timestamp: 0,
  routeShortName: route,
  routeType,
  headsign: null,
  blockId: null,
});

describe('filterVehicles', () => {
  it('returns everything when no route is chosen', () => {
    expect(filterVehicles([v('a', '3'), v('b', '4')], null)).toHaveLength(2);
  });
  it('keeps only the chosen route', () => {
    expect(filterVehicles([v('a', '3'), v('b', '4')], '3').map((x) => x.vehicleId)).toEqual(['a']);
  });
});

describe('countByType', () => {
  it('counts buses, trains and unmatched vehicles', () => {
    expect(countByType([v('a', '3'), v('b', '201', 0), v('c', null, null)])).toEqual({
      buses: 1,
      trains: 1,
      unknown: 1,
    });
  });
});

describe('formatAge', () => {
  it('uses seconds, then minutes, then hours', () => {
    expect(formatAge(7)).toBe('7s ago');
    expect(formatAge(95)).toBe('1 min ago');
    expect(formatAge(4000)).toBe('1 h ago');
  });
  it('never shows negative ages (clocks can be slightly off)', () => {
    expect(formatAge(-3)).toBe('0s ago');
  });
});

describe('liveRouteNumbers', () => {
  it('lists each route once, sorted like people expect', () => {
    const vehicles = [v('a', '201'), v('b', '3'), v('c', '10'), v('d', '3'), v('e', null)];
    expect(liveRouteNumbers(vehicles)).toEqual(['3', '10', '201']);
  });
});
