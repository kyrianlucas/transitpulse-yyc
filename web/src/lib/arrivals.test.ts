import { describe, expect, it } from 'vitest';
import type { ReliabilityStats, StopArrival } from '@transitpulse/shared';
import { formatWait, reliabilityText, statusText } from './arrivals.js';

const arrival = (overrides: Partial<StopArrival>): StopArrival => ({
  tripId: 'T1',
  routeShortName: '3',
  headsign: null,
  scheduledAt: Date.parse('2026-12-06T03:40:00Z') / 1000, // 9:40 p.m. Calgary
  expectedAt: 0,
  delaySeconds: null,
  status: 'scheduled',
  noBusTracked: false,
  ...overrides,
});

describe('formatWait', () => {
  it('says Due under a minute, then minutes, then hours', () => {
    expect(formatWait(1030, 1000)).toBe('Due');
    expect(formatWait(1000 + 4 * 60 + 59, 1000)).toBe('4 min');
    expect(formatWait(1000 + 65 * 60, 1000)).toBe('1 h 5 min');
  });
});

describe('statusText', () => {
  it('describes each kind of arrival', () => {
    expect(statusText(arrival({ status: 'live', delaySeconds: 180 }))).toBe('Live · 3 min late');
    expect(statusText(arrival({ status: 'live', delaySeconds: 10 }))).toBe('Live · on time');
    expect(statusText(arrival({}))).toMatch(/^Scheduled 9:40\s?p\.m\. · no live prediction yet$/);
    expect(statusText(arrival({ status: 'canceled' }))).toBe('Cancelled');
    expect(statusText(arrival({ status: 'skipped' }))).toBe('Not stopping here');
  });
});

describe('reliabilityText', () => {
  it('needs enough history before quoting a percentage', () => {
    const stats = { arrivals: 120, onTimePct: 71.6 } as ReliabilityStats;
    expect(reliabilityText(stats, 21, 'weekend')).toBe(
      'On time 72% of the time around 9 p.m. on weekends',
    );
    expect(reliabilityText({ ...stats, arrivals: 3 }, 8, 'weekday')).toBe(
      'Not enough history around 8 a.m. on weekdays yet',
    );
    expect(reliabilityText(undefined, 8, 'weekday')).toMatch(/^Not enough history/);
  });
});
