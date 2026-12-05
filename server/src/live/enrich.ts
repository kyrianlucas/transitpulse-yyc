import type { LiveVehicle, VehiclePosition } from '@transitpulse/shared';
import type { TripRoute } from '../gtfs/schedule.js';

/** Looks up routes for many trip IDs at once (getRoutesForTrips in production). */
export type RouteLookup = (tripIds: string[]) => Promise<Map<string, TripRoute>>;

/**
 * Adds route numbers to live vehicles.
 *
 * Calgary's vehicle feed only says which *trip* each bus is on, so we look the
 * trip up in the timetable. The same ~300 trips appear in every 30-second feed,
 * so we remember answers in memory and only ask Postgres about trips we haven't
 * seen before. That turns ~300 lookups per poll into a handful.
 */
export class VehicleEnricher {
  private readonly cache = new Map<string, TripRoute | null>();

  constructor(
    private readonly lookup: RouteLookup,
    /** Cap memory use. A day has ~25,000 trips, so this is rarely reached. */
    private readonly maxCacheSize = 50_000,
  ) {}

  async enrich(vehicles: VehiclePosition[]): Promise<LiveVehicle[]> {
    const unknown = [
      ...new Set(
        vehicles.flatMap((v) => (v.tripId && !this.cache.has(v.tripId) ? [v.tripId] : [])),
      ),
    ];

    if (unknown.length > 0) {
      if (this.cache.size + unknown.length > this.maxCacheSize) this.cache.clear();
      const found = await this.lookup(unknown);
      // Remember misses too (as null), so an unknown trip isn't looked up every 30 s.
      for (const tripId of unknown) this.cache.set(tripId, found.get(tripId) ?? null);
    }

    return vehicles.map((v) => {
      const route = v.tripId ? this.cache.get(v.tripId) : null;
      return {
        ...v,
        routeId: v.routeId ?? route?.routeId ?? null,
        routeShortName: route?.routeShortName ?? null,
        routeType: route?.routeType ?? null,
        headsign: route?.headsign ?? null,
        blockId: route?.blockId ?? null,
      };
    });
  }

  /** Call after importing a new timetable, since trip IDs may now mean something else. */
  clear(): void {
    this.cache.clear();
  }
}
