import { describe, expect, it } from 'vitest';
import {
  formatGtfsTime,
  localDate,
  localHourAndDay,
  parseGtfsDate,
  parseGtfsTime,
  previousDate,
  serviceDayStart,
} from './time.js';

const iso = (epochSeconds: number) => new Date(epochSeconds * 1000).toISOString();

describe('parseGtfsTime', () => {
  it('converts HH:MM:SS to seconds', () => {
    expect(parseGtfsTime('00:00:00')).toBe(0);
    expect(parseGtfsTime('08:30:15')).toBe(8 * 3600 + 30 * 60 + 15);
  });

  it('accepts hours past midnight, like 25:10:00', () => {
    expect(parseGtfsTime('25:10:00')).toBe(90_600);
    expect(parseGtfsTime(' 7:05:00')).toBe(7 * 3600 + 5 * 60);
  });

  it('rejects nonsense', () => {
    expect(() => parseGtfsTime('8:61:00')).toThrow(/Invalid GTFS time/);
    expect(() => parseGtfsTime('')).toThrow();
  });

  it('round-trips with formatGtfsTime', () => {
    expect(formatGtfsTime(parseGtfsTime('28:36:00'))).toBe('28:36:00');
  });
});

describe('parseGtfsDate', () => {
  it('adds dashes', () => {
    expect(parseGtfsDate('20261130')).toBe('2026-11-30');
  });
  it('rejects bad dates', () => {
    expect(() => parseGtfsDate('2026-11-30')).toThrow();
  });
});

/*
 * Alberta stopped changing clocks on 2026-11-01 and is now UTC-6 all year ("Alberta Time").
 * Older dates still follow the old rules (UTC-7 in winter, UTC-6 in summer).
 * We never hard-code offsets: the time-zone database built into Node knows both.
 */
describe('serviceDayStart (Calgary)', () => {
  it('is local midnight on an old-rules winter day (UTC-7)', () => {
    expect(iso(serviceDayStart('2025-12-03'))).toBe('2025-12-03T07:00:00.000Z');
  });

  it('is local midnight on a summer day (UTC-6)', () => {
    expect(iso(serviceDayStart('2026-07-01'))).toBe('2026-07-01T06:00:00.000Z');
  });

  it('is UTC-6 in winter since Alberta went to permanent daylight time', () => {
    expect(iso(serviceDayStart('2026-12-03'))).toBe('2026-12-03T06:00:00.000Z');
    // Nov 1, 2026 would have been a fall-back day, but the clocks didn't change.
    expect(iso(serviceDayStart('2026-11-01'))).toBe('2026-11-01T06:00:00.000Z');
  });

  it('is NOT midnight on the spring-forward day: noon minus 12 h', () => {
    // 2026-03-08: clocks jump from 2:00 to 3:00. Noon is 18:00Z, so the day "starts" at 06:00Z,
    // which is 11 p.m. the evening before. A trip at "08:00:00" leaves at 14:00Z = 8 a.m. MDT.
    const start = serviceDayStart('2026-03-08');
    expect(iso(start)).toBe('2026-03-08T06:00:00.000Z');
    expect(iso(start + parseGtfsTime('08:00:00'))).toBe('2026-03-08T14:00:00.000Z');
  });

  it('is NOT midnight on the (last ever) fall-back day either', () => {
    // 2025-11-02: clocks fell back from 2:00 to 1:00. Noon was 19:00Z, so the day starts at 07:00Z,
    // which was 1 a.m. MDT, not midnight.
    expect(iso(serviceDayStart('2025-11-02'))).toBe('2025-11-02T07:00:00.000Z');
  });
});

describe('localDate', () => {
  it('uses Calgary time, not UTC', () => {
    // 05:00Z on Dec 4 is still 11 p.m. on Dec 3 in Calgary (UTC-6).
    expect(localDate(Date.parse('2026-12-04T05:00:00Z'))).toBe('2026-12-03');
    expect(localDate(Date.parse('2026-12-04T07:00:00Z'))).toBe('2026-12-04');
  });
});

describe('previousDate', () => {
  it('handles month and year ends', () => {
    expect(previousDate('2026-12-03')).toBe('2026-12-02');
    expect(previousDate('2027-01-01')).toBe('2026-12-31');
    expect(previousDate('2028-03-01')).toBe('2028-02-29');
  });
});

describe('localHourAndDay', () => {
  it('gives Calgary hour and weekday, even when UTC is already the next day', () => {
    // Sat Dec 5, 2026 9:30 p.m. in Calgary = Sun 03:30 UTC.
    expect(localHourAndDay(Date.parse('2026-12-06T03:30:00Z'))).toEqual({ hour: 21, dayOfWeek: 6 });
    // Just after midnight: hour 0, not 24.
    expect(localHourAndDay(Date.parse('2026-12-07T06:05:00Z'))).toEqual({ hour: 0, dayOfWeek: 1 });
  });
});
