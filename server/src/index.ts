import './env.js';
import { createServer } from 'node:http';
import pg from 'pg';
import { Redis } from 'ioredis';
import { pino } from 'pino';
import { Server } from 'socket.io';
import { createApp } from './app.js';
import { createStopArrivals } from './arrivals/service.js';
import { loadConfig } from './config.js';
import { createCatalog } from './gtfs/catalog.js';
import { createReliability } from './history/stats.js';
import { startBroadcaster, type LiveServer } from './live/broadcaster.js';
import { redisKeyValue } from './live/keyValue.js';
import { createLiveStore } from './live/liveStore.js';
import { redisSubscribe } from './live/redisSubscribe.js';

const config = loadConfig();
const log = pino({ level: config.LOG_LEVEL });

const pool = new pg.Pool({ connectionString: config.DATABASE_URL, max: 5 });
// Don't let a dropped DB connection crash the process; the health check will report it.
pool.on('error', (err) => log.warn({ err }, 'Postgres pool error'));

const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 1 });
redis.on('error', (err) => log.warn({ err: err.message }, 'Redis error'));

const liveStore = createLiveStore(redisKeyValue(redis));

/** If the newest vehicle data is older than this, the worker is probably stuck. */
const MAX_LIVE_AGE_SECONDS = 180;

const catalog = createCatalog(pool);
const reliability = createReliability(pool);

const app = createApp({
  liveStore,
  catalog,
  reliability,
  stopArrivals: createStopArrivals({ db: pool, liveStore, catalog, reliability }),
  logError: (err) => log.error({ err }, 'Request failed'),
  healthChecks: {
    postgres: () => pool.query('SELECT 1'),
    redis: () => redis.ping(),
    liveFeed: async () => {
      const snapshot = await liveStore.getVehicles();
      if (!snapshot) throw new Error('No live data');
      if (Date.now() / 1000 - snapshot.feedTimestamp > MAX_LIVE_AGE_SECONDS) {
        throw new Error('Live data is stale');
      }
    },
  },
});

// Express handles normal HTTP requests. Socket.IO shares the same server and port
// for the long-lived WebSocket connections that push live updates to browsers.
const server = createServer(app);
const io: LiveServer = new Server(server, { serveClient: false });
io.on('connection', (socket) => {
  log.debug({ clients: io.engine.clientsCount }, `Browser connected (${socket.id})`);
});

const stopBroadcaster = await startBroadcaster({
  io,
  store: liveStore,
  subscribe: redisSubscribe(redis),
  onError: (err) => log.error({ err }, 'Broadcast failed'),
});

server.listen(config.PORT, () => {
  log.info(`TransitPulse API listening on http://localhost:${config.PORT}`);
});

// Close connections cleanly on Ctrl+C or when Docker stops the container.
async function shutdown(signal: string) {
  log.info(`${signal} received, shutting down`);
  await stopBroadcaster().catch(() => {});
  await io.close(); // also closes the HTTP server
  await Promise.allSettled([pool.end(), redis.quit()]);
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
