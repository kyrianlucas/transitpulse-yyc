import { describe, expect, it } from 'vitest';
import type { GhostTrip } from '@transitpulse/shared';
import { filterGhosts, formatClock, formatMissing } from './ghosts.js';

const ghost = (tripId: string, route: string): GhostTrip => ({
  tripId,
  routeShortName: route,
  headsign: null,
  startTime: 0,
  endTime: 0,
  missingSince: 0,
  expectedLat: null,
  expectedLon: null,
});

describe('filterGhosts', () => {
  it('keeps every ghost when no route is chosen, else only that route', () => {
    const ghosts = [ghost('a', '3'), ghost('b', '4')];
    expect(filterGhosts(ghosts, null)).toHaveLength(2);
    expect(filterGhosts(ghosts, '4').map((g) => g.tripId)).toEqual(['b']);
  });
});

describe('formatClock', () => {
  it('shows Calgary time (UTC-6), not the viewer’s time zone', () => {
    // 2026-12-04 01:42 UTC = 7:42 p.m. on Dec 3 in Calgary.
    expect(formatClock(Date.parse('2026-12-04T01:42:00Z') / 1000)).toMatch(/^7:42\s?p\.m\.$/);
  });
});

describe('formatMissing', () => {
  it('counts whole minutes since the bus went missing', () => {
    expect(formatMissing(1000, 1000 + 12 * 60 + 30)).toBe('missing 12 min');
    expect(formatMissing(1000, 1010)).toBe('missing 1 min');
  });
});
