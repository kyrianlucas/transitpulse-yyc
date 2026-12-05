/**
 * Ghost buses: trips the timetable says should be on the road, but no bus is running them.
 */

export interface GhostTrip {
  tripId: string;
  routeShortName: string;
  headsign: string | null;
  /** Scheduled start and end (Unix seconds). */
  startTime: number;
  endTime: number;
  /** When we first noticed the trip had no bus (Unix seconds). */
  missingSince: number;
  /** Where the bus should be right now according to the timetable, if we could work it out. */
  expectedLat: number | null;
  expectedLon: number | null;
}

/**
 * The result of one ghost check. Every scheduled bus trip lands in exactly one bucket,
 * so the numbers add up to `scheduled`. Showing them all makes the result easy to trust:
 * "3 ghosts out of 283 scheduled" means more than "3 ghosts".
 */
export interface GhostReport {
  /** The moment checked (the live feed's timestamp, Unix seconds). */
  checkedAt: number;
  /** Bus trips the timetable says are running now. */
  scheduled: number;
  /** A bus is on the trip. */
  tracked: number;
  /** No bus on this trip, but the bus that runs it is still finishing another trip of its block. */
  covered: number;
  /** Calgary Transit cancelled it (riders were told, so not a ghost). */
  canceled: number;
  /** Missing, but only for a few minutes: could still show up. */
  pending: number;
  /** The bus was seen earlier and dropped off near the end of the trip. */
  finishedEarly: number;
  ghosts: GhostTrip[];
}
