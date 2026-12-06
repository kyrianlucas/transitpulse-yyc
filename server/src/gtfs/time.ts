/**
 * Time helpers for GTFS schedules.
 *
 * Two GTFS rules make time tricky:
 * 1. Times can go past 24:00. A bus leaving at "25:10:00" belongs to yesterday's
 *    service day but actually leaves at 1:10 a.m. today.
 * 2. Times count from "noon minus 12 hours" of the service day, not from midnight.
 *    On normal days that IS midnight. On the two daylight-saving days a year it
 *    is not, and treating it as midnight would put every trip an hour off.
 */

export const CALGARY_TZ = 'America/Edmonton';

/** "25:10:00" -> 90600 seconds. Hours may be above 23. */
export function parseGtfsTime(value: string): number {
  const match = /^\s*(\d{1,3}):([0-5]\d):([0-5]\d)\s*$/.exec(value);
  if (!match) throw new Error(`Invalid GTFS time "${value}"`);
  const [, h, m, s] = match;
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

/** 90600 -> "25:10:00". Useful for logs and debugging. */
export function formatGtfsTime(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

/** "20261130" -> "2026-11-30" (the format Postgres expects for a date). */
export function parseGtfsDate(value: string): string {
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(value.trim());
  if (!match) throw new Error(`Invalid GTFS date "${value}"`);
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/** How far a time zone is ahead of UTC at a given moment, in ms. Calgary: -7 h or -6 h. */
function tzOffsetMs(epochMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(epochMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return asUtc - Math.floor(epochMs / 1000) * 1000;
}

/**
 * The real moment (Unix seconds) that a service day's times count from:
 * noon local time on that date, minus 12 hours.
 */
export function serviceDayStart(date: string, timeZone: string = CALGARY_TZ): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const noonAsIfUtc = Date.UTC(y, m - 1, d, 12);
  const noonLocal = noonAsIfUtc - tzOffsetMs(noonAsIfUtc, timeZone);
  return noonLocal / 1000 - 12 * 3600;
}

/** The local calendar date ("YYYY-MM-DD") in Calgary at a given moment. */
export function localDate(epochMs: number, timeZone: string = CALGARY_TZ): string {
  // The en-CA locale happens to format dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(epochMs));
}

/** "2026-12-03" -> "2026-12-02". Works across month and year ends. */
export function previousDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

/** The hour (0-23) and day of week (0 = Sunday) in Calgary at a given moment. */
export function localHourAndDay(
  epochMs: number,
  timeZone: string = CALGARY_TZ,
): { hour: number; dayOfWeek: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(new Date(epochMs));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return { hour: Number(get('hour')), dayOfWeek: days.indexOf(get('weekday')) };
}
