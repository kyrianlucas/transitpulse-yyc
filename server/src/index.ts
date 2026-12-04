import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import { Redis } from 'ioredis';
import { pino } from 'pino';
import { createApp } from './app.js';
import { loadConfig } from './config.js';

// The .env file lives at the repo root, one folder above server/.
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

const config = loadConfig();
const log = pino({ level: config.LOG_LEVEL });

const pool = new pg.Pool({ connectionString: config.DATABASE_URL, max: 5 });
// Don't let a dropped DB connection crash the process; the health check will report it.
pool.on('error', (err) => log.warn({ err }, 'Postgres pool error'));

const redis = new Redis(config.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
redis.on('error', (err) => log.warn({ err: err.message }, 'Redis error'));

const app = createApp({
  healthChecks: {
    postgres: () => pool.query('SELECT 1'),
    redis: () => redis.ping(),
  },
});

const server = app.listen(config.PORT, () => {
  log.info(`TransitPulse API listening on http://localhost:${config.PORT}`);
});

// Close connections cleanly on Ctrl+C or when Docker stops the container.
async function shutdown(signal: string) {
  log.info(`${signal} received, shutting down`);
  server.close();
  await Promise.allSettled([pool.end(), redis.quit()]);
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
