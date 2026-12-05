import type { GhostReport, VehiclesSnapshot } from '@transitpulse/shared';
import { getTripsActiveAt, type Db, type ScheduledTrip } from '../gtfs/schedule.js';
import { GhostDetector } from './detector.js';
import { expectedPosition, getTripPaths } from './position.js';

/**
 * If the City's feed stops updating, every trip that starts afterwards would look
 * like a ghost. So when the newest data is older than this, we skip the check.
 */
export const MAX_FEED_AGE_SECONDS = 180;

export interface GhostCheckerDeps {
  db: Db;
  detector?: GhostDetector;
  /** Injected in tests. */
  getScheduled?: typeof getTripsActiveAt;
  getPaths?: typeof getTripPaths;
}

export interface GhostCheck {
  report: GhostReport;
  /** Every trip the timetable said was running (for the reliability history). */
  scheduled: ScheduledTrip[];
}

/**
 * Glue between the database and the pure detector: load the trips that should be
 * running, run the detector, then add "where it should be now" to each ghost.
 */
export function createGhostChecker(deps: GhostCheckerDeps) {
  const detector = deps.detector ?? new GhostDetector();
  const getScheduled = deps.getScheduled ?? getTripsActiveAt;
  const getPaths = deps.getPaths ?? getTripPaths;

  return async (
    vehicles: VehiclesSnapshot,
    canceledTripIds: ReadonlySet<string>,
    wallClockSeconds: number,
  ): Promise<GhostCheck | null> => {
    if (wallClockSeconds - vehicles.feedTimestamp > MAX_FEED_AGE_SECONDS) return null;

    // Check against the feed's own time, not the wall clock: the feed is ~40-60 s
    // behind real time, and comparing it to "now" would make every bus look late.
    const now = vehicles.feedTimestamp;
    const scheduled = await getScheduled(deps.db, now);
    const result = detector.check({ now, scheduled, vehicles: vehicles.data, canceledTripIds });

    const paths = await getPaths(
      deps.db,
      result.ghosts.map((g) => ({ tripId: g.trip.tripId, serviceDate: g.trip.serviceDate })),
    );

    const report: GhostReport = {
      ...result,
      ghosts: result.ghosts.map(({ trip, missingSince }) => {
        const position = expectedPosition(paths.get(trip.tripId) ?? [], now);
        return {
          tripId: trip.tripId,
          routeShortName: trip.routeShortName,
          headsign: trip.headsign,
          startTime: trip.startTime,
          endTime: trip.endTime,
          missingSince,
          expectedLat: position?.lat ?? null,
          expectedLon: position?.lon ?? null,
        };
      }),
    };
    return { report, scheduled };
  };
}

export type GhostChecker = ReturnType<typeof createGhostChecker>;
