import type { FeedUpdate } from '@transitpulse/shared';
import type { GhostChecker } from '../ghosts/checker.js';
import type { HistoryRecorder } from '../history/recorder.js';
import type { VehicleEnricher } from './enrich.js';
import type { LiveStore } from './liveStore.js';

export interface UpdateHandlerDeps {
  store: LiveStore;
  enricher: VehicleEnricher;
  /** Optional so tests can leave out the parts they don't test. */
  checkGhosts?: GhostChecker;
  history?: Pick<HistoryRecorder, 'recordArrivals' | 'recordTripChecks'>;
  wallClock?: () => number;
}

/**
 * What the worker does with each fresh feed: add route details to vehicles,
 * save the result to the live store (Redis), check for ghost buses, and write
 * reliability history to Postgres. Returns a one-line summary for the log.
 */
export function createUpdateHandler(deps: UpdateHandlerDeps) {
  const { store, enricher, checkGhosts, history } = deps;
  const wallClock = deps.wallClock ?? (() => Math.floor(Date.now() / 1000));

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
          const check = await checkGhosts(snapshot, canceledTripIds, wallClock());
          if (check) {
            const { report, scheduled } = check;
            await store.saveGhosts(report);
            const ghostIds = new Set(report.ghosts.map((g) => g.tripId));
            await history?.recordTripChecks(scheduled, ghostIds, canceledTripIds, report.checkedAt);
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
        let summary = `${update.data.length} trip updates (${canceledTripIds.size} cancelled)`;
        if (history) {
          const saved = await history.recordArrivals(update.data, feedTimestamp);
          summary += `; ${saved} stop arrivals recorded`;
        }
        return summary;
      }
      case 'alerts': {
        await store.saveAlerts({ feedTimestamp, fetchedAt, data: update.data });
        return `${update.data.length} service alerts`;
      }
    }
  };
}
