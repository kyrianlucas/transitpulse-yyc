import type { GhostTrip } from '@transitpulse/shared';

/** Keep only one route's ghosts, or all of them when no route is chosen. */
export function filterGhosts(ghosts: GhostTrip[], route: string | null): GhostTrip[] {
  return route ? ghosts.filter((g) => g.routeShortName === route) : ghosts;
}

const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Edmonton', // Calgary time, whatever time zone the viewer is in
  hour: 'numeric',
  minute: '2-digit',
});

/** A Unix time as a Calgary wall-clock time, e.g. "7:42 p.m.". */
export function formatClock(unixSeconds: number): string {
  return clock.format(new Date(unixSeconds * 1000));
}

/** "missing 12 min", rounded down, never below 1 min (we only call it a ghost after 5). */
export function formatMissing(missingSince: number, now: number): string {
  const minutes = Math.max(1, Math.floor((now - missingSince) / 60));
  return `missing ${minutes} min`;
}
