import { formatDelay, type ReliabilityStats, type StopArrival } from '@transitpulse/shared';
import { formatClock } from './ghosts.js';
import { formatHour, formatPct, isReliable } from './reliability.js';

/** "Due", "4 min", "1 h 5 min": how long until the bus is expected. */
export function formatWait(expectedAt: number, now: number): string {
  const minutes = Math.floor((expectedAt - now) / 60);
  if (minutes < 1) return 'Due';
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** One short line saying how sure we are about this arrival. */
export function statusText(a: StopArrival): string {
  switch (a.status) {
    case 'live':
      return `Live · ${formatDelay(a.delaySeconds ?? 0).toLowerCase()}`;
    case 'scheduled':
      return `Scheduled ${formatClock(a.scheduledAt)} · no live prediction yet`;
    case 'canceled':
      return 'Cancelled';
    case 'skipped':
      return 'Not stopping here';
  }
}

/** "On time 72% of the time around 9 p.m. on weekends" or why we can't say yet. */
export function reliabilityText(
  stats: ReliabilityStats | undefined,
  hour: number,
  dayType: 'weekday' | 'weekend',
): string {
  const when = `around ${formatHour(hour)} on ${dayType}s`;
  if (!stats || !isReliable(stats)) return `Not enough history ${when} yet`;
  return `On time ${formatPct(stats.onTimePct)} of the time ${when}`;
}
