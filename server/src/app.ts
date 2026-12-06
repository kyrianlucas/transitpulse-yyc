import express, { type ErrorRequestHandler, type Express } from 'express';
import type { HealthResponse, ServiceState } from '@transitpulse/shared';
import { arrivalsRouter } from './api/arrivalsRoutes.js';
import { catalogRouter } from './api/catalogRoutes.js';
import { liveRouter } from './api/liveRoutes.js';
import { reliabilityRouter } from './api/reliabilityRoutes.js';
import { BadRequestError } from './api/validate.js';
import type { StopArrivals } from './arrivals/service.js';
import type { Catalog } from './gtfs/catalog.js';
import type { Reliability } from './history/stats.js';
import type { LiveStore } from './live/liveStore.js';

/** A health check resolves if the service is reachable and throws if not. */
export type HealthCheck = () => Promise<unknown>;

export interface AppDeps {
  /** Named checks, e.g. { postgres: () => pool.query('SELECT 1') }. */
  healthChecks: Record<string, HealthCheck>;
  liveStore: LiveStore;
  catalog: Catalog;
  reliability: Reliability;
  stopArrivals: StopArrivals;
  /** Injected in tests to control "now". */
  now?: () => number;
  /** Where to report unexpected errors (pino in production). */
  logError?: (err: unknown) => void;
}

/**
 * Build the Express app without starting it.
 * Passing dependencies in (instead of importing real connections) lets tests
 * use fake ones, so tests need no database.
 */
export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  app.get('/api/health', async (_req, res) => {
    const entries = await Promise.all(
      Object.entries(deps.healthChecks).map(async ([name, check]) => {
        try {
          await check();
          return [name, 'up'] as const;
        } catch {
          return [name, 'down'] as const;
        }
      }),
    );

    const services: Record<string, ServiceState> = Object.fromEntries(entries);
    const allUp = entries.every(([, state]) => state === 'up');
    const body: HealthResponse = {
      status: allUp ? 'ok' : 'degraded',
      services,
      checkedAt: new Date().toISOString(),
    };
    res.status(allUp ? 200 : 503).json(body);
  });

  app.use('/api', liveRouter(deps.liveStore, deps.now));
  app.use('/api', catalogRouter(deps.catalog));
  app.use('/api', reliabilityRouter(deps.reliability, deps.now));
  app.use('/api', arrivalsRouter(deps.stopArrivals));

  // Unknown /api URLs get a JSON 404 (instead of Express' default HTML page).
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Express 5 sends errors thrown in async handlers here automatically.
  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof BadRequestError) {
      res.status(400).json({ error: err.message });
      return;
    }
    deps.logError?.(err);
    // Never leak internal details (SQL, stack traces) to the browser.
    res.status(500).json({ error: 'Something went wrong' });
  };
  app.use(errorHandler);

  return app;
}
