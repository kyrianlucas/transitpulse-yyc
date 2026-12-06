import type { StopArrivalsResponse } from '@transitpulse/shared';
import type { Catalog } from '../gtfs/catalog.js';
import {
  createServiceDays,
  getScheduledDepartures,
  type Db,
  type ScheduledDeparture,
  type ServiceDay,
} from '../gtfs/schedule.js';
import { localHourAndDay } from '../gtfs/time.js';
import type { Reliability } from '../history/stats.js';
import type { LiveStore } from '../live/liveStore.js';
import {
  EMPTY_PREDICTIONS,
  indexPredictions,
  mergeArrivals,
  type PredictionIndex,
} from './merge.js';

/** Look this far ahead for buses. */
export const LOOK_AHEAD_SECONDS = 90 * 60;
/** And this far back: a bus scheduled an hour ago may still be coming if it's very late. */
const LOOK_BACK_SECONDS = 60 * 60;
/** How many past days of history the "at this hour" reliability uses. */
export const RELIABILITY_DAYS = 28;
/** The trip updates snapshot is ~1 MB of JSON; reuse a parsed copy for this long. */
const PREDICTIONS_CACHE_MS = 15_000;
/** Ignore a ghost report older than this (the worker may have stopped). */
const MAX_GHOST_REPORT_AGE_SECONDS = 300;

export interface StopArrivalsDeps {
  db: Db;
  liveStore: Pick<LiveStore, 'getTripUpdates' | 'getGhosts'>;
  catalog: Pick<Catalog, 'getStop'>;
  reliability: Pick<Reliability, 'atHour'>;
  /** Injected in tests. */
  serviceDays?: (epochSeconds: number) => Promise<ServiceDay[]>;
  getDepartures?: typeof getScheduledDepartures;
  now?: () => number;
}

export function createStopArrivals(deps: StopArrivalsDeps) {
  const now = deps.now ?? Date.now;
  const serviceDays = deps.serviceDays ?? createServiceDays(deps.db);
  const getDepartures = deps.getDepartures ?? getScheduledDepartures;

  // Many people may look at stops at once; parse the big predictions snapshot
  // at most every 15 s instead of on every request.
  let cached: {
    at: number;
    value: Promise<{ index: PredictionIndex; feedTimestamp: number | null }>;
  } | null = null;
  const loadPredictions = () => {
    if (!cached || now() - cached.at > PREDICTIONS_CACHE_MS) {
      const value = deps.liveStore.getTripUpdates().then((snapshot) => ({
        index: snapshot ? indexPredictions(snapshot.data) : EMPTY_PREDICTIONS,
        feedTimestamp: snapshot?.feedTimestamp ?? null,
      }));
      // Don't keep a failed load: try again on the next request.
      value.catch(() => (cached = null));
      cached = { at: now(), value };
    }
    return cached.value;
  };

  return {
    /** Next arrivals at a stop, or null if there is no such stop. */
    async forStop(stopId: string, limit = 10): Promise<StopArrivalsResponse | null> {
      const stop = await deps.catalog.getStop(stopId);
      if (!stop) return null;
      const nowSeconds = Math.floor(now() / 1000);

      const [days, predictions, ghostReport] = await Promise.all([
        serviceDays(nowSeconds),
        loadPredictions(),
        deps.liveStore.getGhosts(),
      ]);
      const scheduled: ScheduledDeparture[] = await getDepartures(
        deps.db,
        stopId,
        days,
        nowSeconds - LOOK_BACK_SECONDS,
        nowSeconds + LOOK_AHEAD_SECONDS,
      );
      const freshGhosts =
        ghostReport && nowSeconds - ghostReport.checkedAt <= MAX_GHOST_REPORT_AGE_SECONDS
          ? new Set(ghostReport.ghosts.map((g) => g.tripId))
          : new Set<string>();

      const arrivals = mergeArrivals(scheduled, predictions.index, freshGhosts, nowSeconds, limit);

      // "How reliable is this route at this hour?" Weekdays and weekends run
      // very different service, so compare like with like.
      const { hour, dayOfWeek } = localHourAndDay(nowSeconds * 1000);
      const dayType = dayOfWeek === 0 || dayOfWeek === 6 ? 'weekend' : 'weekday';
      const routes = [...new Set(arrivals.map((a) => a.routeShortName))];
      const routeStats = await deps.reliability.atHour(
        routes,
        hour,
        dayType,
        RELIABILITY_DAYS,
        nowSeconds,
      );

      return {
        stop,
        now: nowSeconds,
        predictionsFeedTimestamp: predictions.feedTimestamp,
        arrivals,
        reliability: { hour, dayType, days: RELIABILITY_DAYS, routes: routeStats },
      };
    },
  };
}

export type StopArrivals = ReturnType<typeof createStopArrivals>;
