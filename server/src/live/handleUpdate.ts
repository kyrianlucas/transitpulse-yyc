import type { FeedUpdate } from '@transitpulse/shared';
import type { GhostChecker } from '../ghosts/checker.js';
import type { VehicleEnricher } from './enrich.js';
import type { LiveStore } from './liveStore.js';

/**
 * What the worker does with each fresh feed: add route details to vehicles,
 * save the result to the live store (Redis) and, after each vehicle update,
 * check for ghost buses. Returns a one-line summary for the log.
 */
export function createUpdateHandler(
  store: LiveStore,
  enricher: VehicleEnricher,
  checkGhosts?: GhostChecker,
  wallClock: () => number = () => Math.floor(Date.now() / 1000),
) {
  // The trip updates feed arrives separately; remember its cancellations for the ghost check.
  let canceledTripIds: ReadonlySet<string> = new Set();

  return async (update: FeedUpdate): Promise<string> => {
    const { feedTimestamp, fetchedAt } = update;

    switch (update.kind) {
      case 'vehiclePositions': {
        const vehicles = await enricher.enrich(update.data);
        const snapshot = { feedTimestamp, fetchedAt, data: vehicles };
        await store.saveVehicles(snapshot);
        const matched = vehicles.filter((v) => v.routeShortName).length;
        let summary = `${vehicles.length} vehicles (${matched} matched to a route)`;

        if (checkGhosts) {
          const report = await checkGhosts(snapshot, canceledTripIds, wallClock());
          if (report) {
            await store.saveGhosts(report);
            summary += `; ${report.ghosts.length} ghost(s) of ${report.scheduled} scheduled buses`;
          } else {
            summary += '; ghost check skipped (feed too old)';
          }
        }
        return summary;
      }
      case 'tripUpdates': {
        canceledTripIds = new Set(update.data.filter((t) => t.canceled).map((t) => t.tripId));
        await store.saveTripUpdates({ feedTimestamp, fetchedAt, data: update.data });
        return `${update.data.length} trip updates (${canceledTripIds.size} cancelled)`;
      }
      case 'alerts': {
        await store.saveAlerts({ feedTimestamp, fetchedAt, data: update.data });
        return `${update.data.length} service alerts`;
      }
    }
  };
}
