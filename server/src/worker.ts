import './env.js';
import pg from 'pg';
import { Redis } from 'ioredis';
import { pino } from 'pino';
import { loadConfig } from './config.js';
import { createGhostChecker } from './ghosts/checker.js';
import { getRoutesForTrips } from './gtfs/schedule.js';
import { createHistoryRecorder } from './history/recorder.js';
import { VehicleEnricher } from './live/enrich.js';
import { createUpdateHandler } from './live/handleUpdate.js';
import { redisKeyValue } from './live/keyValue.js';
import { createLiveStore } from './live/liveStore.js';
import { FeedPoller } from './realtime/poller.js';

/**
 * The background worker: a separate process from the API server.
 *
 * Every 30 s it downloads the live feeds, adds route numbers to vehicles
 * (from the timetable in Postgres) and saves the result to Redis, where the
 * API server reads it. It also checks for ghost buses and writes reliability
 * history (delays, ghosts) to Postgres. Keeping this separate means a slow download never
 * slows down web requests, and you could run one worker for many API servers.
 */

const config = loadConfig();
const log = pino({ level: config.LOG_LEVEL });

const pool = new pg.Pool({ connectionString: config.DATABASE_URL, max: 2 });
pool.on('error', (err) => log.warn({ err: err.message }, 'Postgres pool error'));
const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 1 });
redis.on('error', (err) => log.warn({ err: err.message }, 'Redis error'));

const enricher = new VehicleEnricher((tripIds) => getRoutesForTrips(pool, tripIds));
const history = createHistoryRecorder(pool);
const handleUpdate = createUpdateHandler({
  store: createLiveStore(redisKeyValue(redis)),
  enricher,
  checkGhosts: createGhostChecker({ db: pool }),
  history,
});

// Old history is deleted once at start-up and then once a day, so the tables don't grow forever.
async function pruneHistory() {
  try {
    const deleted = await history.prune(Math.floor(Date.now() / 1000));
    if (deleted > 0) log.info(`Deleted ${deleted} history rows older than the retention period`);
  } catch (err) {
    log.warn({ err: (err as Error).message }, 'Pruning history failed');
  }
}
void pruneHistory();
const pruneTimer = setInterval(() => void pruneHistory(), 24 * 3600 * 1000);

const poller = new FeedPoller({
  urls: {
    vehiclePositions: config.GTFS_RT_VEHICLE_POSITIONS_URL,
    tripUpdates: config.GTFS_RT_TRIP_UPDATES_URL,
    alerts: config.GTFS_RT_ALERTS_URL,
  },
  intervalMs: config.POLL_INTERVAL_SECONDS * 1000,
  onUpdate: async (update) => {
    const summary = await handleUpdate(update);
    // How old the City's data was when we got it. Useful for spotting a stale feed.
    const ageSeconds = update.fetchedAt - update.feedTimestamp;
    log.info({ feed: update.kind, ageSeconds }, `Saved ${summary} (feed ${ageSeconds}s old)`);
  },
  onUnchanged: (kind) => log.debug({ feed: kind }, 'No new data since last download'),
  onError: (kind, error, retryInMs) =>
    log.warn({ feed: kind, err: error.message }, `Update failed, retrying in ${retryInMs / 1000}s`),
});

log.info(`Worker started: polling 3 feeds every ${config.POLL_INTERVAL_SECONDS}s`);
poller.start();

async function shutdown(signal: string) {
  log.info(`${signal} received, stopping worker`);
  poller.stop();
  clearInterval(pruneTimer);
  await Promise.allSettled([pool.end(), redis.quit()]);
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
