import type { ReliabilityCell, ReliabilityStats } from '@transitpulse/shared';

/** Below this many measured arrivals a percentage is too shaky to trust. */
export const MIN_ARRIVALS = 20;

/*
 * Heatmap colours: ONE hue (blue), light to dark, because on-time % is a
 * single amount going from less to more. More on time = darker.
 * The numbers are grouped into 5 bands so each colour means something you can
 * read off the legend. (Checked with a palette validator: the steps are evenly
 * spaced in lightness and the lightest one still stands out from the white page.)
 * The cell's number is always printed too, so nobody has to
 * rely on telling shades apart.
 */
export const ON_TIME_BANDS = [
  { min: 85, label: '85%+', fill: '#0e3d7e', ink: '#fff' },
  { min: 75, label: '75–85%', fill: '#1b64be', ink: '#fff' },
  { min: 65, label: '65–75%', fill: '#257de0', ink: '#fff' },
  { min: 50, label: '50–65%', fill: '#519ced', ink: '#1c1c1c' },
  { min: 0, label: 'under 50%', fill: '#84b9f3', ink: '#1c1c1c' },
] as const;

export type OnTimeBand = (typeof ON_TIME_BANDS)[number];

export function onTimeBand(pct: number): OnTimeBand {
  return ON_TIME_BANDS.find((b) => pct >= b.min) ?? ON_TIME_BANDS[ON_TIME_BANDS.length - 1]!;
}

export function formatPct(pct: number | null): string {
  return pct === null ? '–' : `${Math.round(pct)}%`;
}

/** Monday first, like most Canadian calendars. 0 = Sunday in the data. */
export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** "6 a.m.", "12 p.m.", "11 p.m.". */
export function formatHour(hour: number): string {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h} ${hour < 12 ? 'a.m.' : 'p.m.'}`;
}

/** The hours to show as columns: from the first to the last hour that has any data. */
export function hourRange(cells: ReliabilityCell[]): number[] {
  if (cells.length === 0) return [];
  const hours = cells.map((c) => c.hour);
  const from = Math.min(...hours);
  const to = Math.max(...hours);
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

/** Has enough data to show a percentage. */
export const isReliable = (s: ReliabilityStats) => s.arrivals >= MIN_ARRIVALS;
