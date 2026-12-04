import './env.js';
import { pino } from 'pino';
import type { FeedUpdate } from '@transitpulse/shared';
import { loadConfig } from './config.js';
import { FeedPoller } from './realtime/poller.js';

/**
 * The background worker: a separate process from the API server.
 *
 * Keeping it separate means a slow download never slows down web requests, and
 * in production you could run exactly one worker but many API servers.
 * In Phase 3 it will save each update to Redis; for now it logs a summary.
 */

const config = loadConfig();
const log = pino({ level: config.LOG_LEVEL });

function describe(update: FeedUpdate): string {
  switch (update.kind) {
    case 'vehiclePositions':
      return `${update.data.length} vehicles`;
    case 'tripUpdates': {
      const canceled = update.data.filter((t) => t.canceled).length;
      return `${update.data.length} trip updates (${canceled} cancelled)`;
    }
    case 'alerts':
      return `${update.data.length} service alerts`;
  }
}

const poller = new FeedPoller({
  urls: {
    vehiclePositions: config.GTFS_RT_VEHICLE_POSITIONS_URL,
    tripUpdates: config.GTFS_RT_TRIP_UPDATES_URL,
    alerts: config.GTFS_RT_ALERTS_URL,
  },
  intervalMs: config.POLL_INTERVAL_SECONDS * 1000,
  onUpdate: (update) => {
    // How old the City's data was when we got it. Useful for spotting a stale feed.
    const ageSeconds = update.fetchedAt - update.feedTimestamp;
    log.info({ feed: update.kind, ageSeconds }, `${describe(update)} (feed ${ageSeconds}s old)`);
  },
  onUnchanged: (kind) => log.debug({ feed: kind }, 'No new data since last download'),
  onError: (kind, error, retryInMs) =>
    log.warn(
      { feed: kind, err: error.message },
      `Download failed, retrying in ${retryInMs / 1000}s`,
    ),
});

log.info(`Worker started: polling 3 feeds every ${config.POLL_INTERVAL_SECONDS}s`);
poller.start();

function shutdown(signal: string) {
  log.info(`${signal} received, stopping worker`);
  poller.stop();
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
