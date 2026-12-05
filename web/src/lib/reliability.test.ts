import { describe, expect, it } from 'vitest';
import type { ReliabilityCell } from '@transitpulse/shared';
import { formatHour, formatPct, hourRange, onTimeBand } from './reliability.js';

describe('onTimeBand', () => {
  it('puts each percentage in its band, including the edges', () => {
    expect(onTimeBand(100).label).toBe('85%+');
    expect(onTimeBand(85).label).toBe('85%+');
    expect(onTimeBand(84.9).label).toBe('75–85%');
    expect(onTimeBand(50).label).toBe('50–65%');
    expect(onTimeBand(0).label).toBe('under 50%');
  });
});

describe('formatting', () => {
  it('rounds percentages and shows a dash when there is no data', () => {
    expect(formatPct(72.46)).toBe('72%');
    expect(formatPct(null)).toBe('–');
  });
  it('shows hours the way people say them', () => {
    expect([0, 6, 12, 23].map(formatHour)).toEqual(['12 a.m.', '6 a.m.', '12 p.m.', '11 p.m.']);
  });
});

describe('hourRange', () => {
  it('covers the first to the last hour with data, without gaps', () => {
    const cell = (hour: number) => ({ hour }) as ReliabilityCell;
    expect(hourRange([cell(9), cell(6), cell(8)])).toEqual([6, 7, 8, 9]);
    expect(hourRange([])).toEqual([]);
  });
});
