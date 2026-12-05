import { ROUTE_TYPE, type GhostReport, type LiveVehicle } from '@transitpulse/shared';
import type { ScheduledTrip } from '../gtfs/schedule.js';

/**
 * Ghost bus detection.
 *
 * The simple idea: "the timetable says this trip is running, but no bus reports
 * being on it". Real data needs more care than that, so every trip the timetable
 * says is running goes through these checks, in order:
 *
 *  1. tracked        a bus reports being on this trip                  -> fine
 *  2. canceled       Calgary Transit cancelled it (riders were told)   -> not a ghost
 *  3. covered        the bus that runs this trip is still on the
 *                    previous trip of its block (running late), or has
 *                    already moved on to the next one                  -> not a ghost
 *  4. signal gap     a bus was on this trip a moment ago               -> wait
 *  5. finished early a bus ran this trip earlier and disappeared
 *                    in the last few minutes of it                     -> not a ghost
 *  6. pending        missing, but for less than a few minutes          -> wait
 *  7. ghost          missing for longer than that                      -> GHOST
 *
 * CTrains are skipped: Calgary's live feed has no train positions at all,
 * so every train would look like a ghost.
 *
 * The detector remembers what it saw in earlier checks (which trips had a bus,
 * and since when a trip has been missing). That memory is what makes rules 4-6 possible.
 */

export interface GhostThresholds {
  /** How long a trip must be missing before we call it a ghost. */
  missingGraceSeconds: number;
  /** A bus seen this recently is treated as a GPS/signal gap, not missing. */
  signalGapSeconds: number;
  /** Buses often finish a little early and drop out; ignore that in the trip's last minutes. */
  endWindowSeconds: number;
}

export const DEFAULT_THRESHOLDS: GhostThresholds = {
  missingGraceSeconds: 5 * 60,
  signalGapSeconds: 3 * 60,
  endWindowSeconds: 5 * 60,
};

/** Forget trips we haven't thought about for this long, so memory doesn't grow forever. */
const FORGET_AFTER_SECONDS = 6 * 3600;

export interface DetectorInput {
  /** The moment being checked: the live feed's timestamp, not the wall clock. */
  now: number;
  /** Trips the timetable says are running at `now`. */
  scheduled: ScheduledTrip[];
  vehicles: LiveVehicle[];
  canceledTripIds: ReadonlySet<string>;
}

export interface GhostCandidate {
  trip: ScheduledTrip;
  missingSince: number;
}

export type DetectorResult = Omit<GhostReport, 'ghosts'> & { ghosts: GhostCandidate[] };

export class GhostDetector {
  /** tripId -> last time a bus reported being on it. */
  private readonly lastSeen = new Map<string, number>();
  /** tripId -> first time we noticed it had no bus. */
  private readonly missingSince = new Map<string, number>();

  constructor(private readonly thresholds: GhostThresholds = DEFAULT_THRESHOLDS) {}

  check({ now, scheduled, vehicles, canceledTripIds }: DetectorInput): DetectorResult {
    const t = this.thresholds;

    const liveTrips = new Set<string>();
    // block -> trips its bus is on right now
    const liveBlocks = new Map<string, Set<string>>();
    for (const v of vehicles) {
      if (!v.tripId) continue;
      liveTrips.add(v.tripId);
      this.lastSeen.set(v.tripId, now);
      if (v.blockId) {
        const trips = liveBlocks.get(v.blockId) ?? new Set<string>();
        trips.add(v.tripId);
        liveBlocks.set(v.blockId, trips);
      }
    }

    const result: DetectorResult = {
      checkedAt: now,
      scheduled: 0,
      tracked: 0,
      covered: 0,
      canceled: 0,
      pending: 0,
      finishedEarly: 0,
      ghosts: [],
    };

    for (const trip of scheduled) {
      if (trip.routeType === ROUTE_TYPE.CTRAIN) continue;
      result.scheduled++;
      const id = trip.tripId;

      if (liveTrips.has(id)) {
        result.tracked++;
        this.missingSince.delete(id);
        continue;
      }
      if (canceledTripIds.has(id)) {
        result.canceled++;
        this.missingSince.delete(id);
        continue;
      }
      const blockTrips = trip.blockId ? liveBlocks.get(trip.blockId) : undefined;
      if (blockTrips && blockTrips.size > 0) {
        result.covered++;
        this.missingSince.delete(id);
        continue;
      }

      const seen = this.lastSeen.get(id);
      if (seen !== undefined && now - seen < t.signalGapSeconds) {
        result.pending++;
        continue;
      }
      if (seen !== undefined && trip.endTime - now <= t.endWindowSeconds) {
        result.finishedEarly++;
        continue;
      }

      const since = this.missingSince.get(id) ?? now;
      this.missingSince.set(id, since);
      if (now - since < t.missingGraceSeconds) {
        result.pending++;
      } else {
        result.ghosts.push({ trip, missingSince: since });
      }
    }

    this.forgetOld(now);
    result.ghosts.sort(
      (a, b) =>
        a.trip.routeShortName.localeCompare(b.trip.routeShortName, 'en', { numeric: true }) ||
        a.trip.startTime - b.trip.startTime,
    );
    return result;
  }

  private forgetOld(now: number): void {
    for (const map of [this.lastSeen, this.missingSince]) {
      for (const [tripId, time] of map) {
        if (now - time > FORGET_AFTER_SECONDS) map.delete(tripId);
      }
    }
  }
}
