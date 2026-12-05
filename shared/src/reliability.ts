/**
 * Route reliability, worked out from the history the worker records.
 */

/**
 * "On time" means no more than 1 minute early and no more than 5 minutes late,
 * a common definition in North American transit. Early counts as a miss
 * because a rider who arrives on schedule has already missed an early bus.
 */
export const ON_TIME_WINDOW = { earlySeconds: 60, lateSeconds: 300 } as const;

export interface ReliabilityStats {
  /** Stop arrivals measured. */
  arrivals: number;
  /** Percentages (0-100) of those arrivals; null when there are none. */
  onTimePct: number | null;
  earlyPct: number | null;
  latePct: number | null;
  /** Average delay in seconds (negative = early on average). */
  avgDelaySeconds: number | null;
  /** Scheduled bus trips the ghost check looked at. */
  tripsChecked: number;
  ghostTrips: number;
  /** Share of checked trips that were ghosts (0-100); null when none were checked. */
  ghostPct: number | null;
  canceledTrips: number;
}

/** Stats for one day of the week and hour of the day (Calgary time). */
export interface ReliabilityCell extends ReliabilityStats {
  /** 0 = Sunday ... 6 = Saturday. */
  dayOfWeek: number;
  /** 0-23 */
  hour: number;
}

interface Period {
  /** How many days back the numbers go. */
  days: number;
  /** The period covered, Unix seconds. */
  from: number;
  to: number;
}

export interface RouteReliability extends Period {
  route: string;
  overall: ReliabilityStats;
  /** Only cells that have data. */
  cells: ReliabilityCell[];
}

export interface RouteReliabilitySummary extends ReliabilityStats {
  route: string;
}

export interface ReliabilityOverview extends Period {
  routes: RouteReliabilitySummary[];
}
