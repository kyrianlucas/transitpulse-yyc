import type { FeedUpdate } from '@transitpulse/shared';
import type { VehicleEnricher } from './enrich.js';
import type { LiveStore } from './liveStore.js';

/**
 * What the worker does with each fresh feed: add route details to vehicles,
 * then save the result to the live store (Redis).
 * Returns a one-line summary for the log.
 */
export function createUpdateHandler(store: LiveStore, enricher: VehicleEnricher) {
  return async (update: FeedUpdate): Promise<string> => {
    const { feedTimestamp, fetchedAt } = update;

    switch (update.kind) {
      case 'vehiclePositions': {
        const vehicles = await enricher.enrich(update.data);
        await store.saveVehicles({ feedTimestamp, fetchedAt, data: vehicles });
        const matched = vehicles.filter((v) => v.routeShortName).length;
        return `${vehicles.length} vehicles (${matched} matched to a route)`;
      }
      case 'tripUpdates': {
        await store.saveTripUpdates({ feedTimestamp, fetchedAt, data: update.data });
        const canceled = update.data.filter((t) => t.canceled).length;
        return `${update.data.length} trip updates (${canceled} cancelled)`;
      }
      case 'alerts': {
        await store.saveAlerts({ feedTimestamp, fetchedAt, data: update.data });
        return `${update.data.length} service alerts`;
      }
    }
  };
}
