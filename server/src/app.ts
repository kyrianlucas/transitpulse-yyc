import express, { type Express } from 'express';
import type { HealthResponse, ServiceState } from '@transitpulse/shared';

/** A health check resolves if the service is reachable and throws if not. */
export type HealthCheck = () => Promise<unknown>;

export interface AppDeps {
  /** Named checks, e.g. { postgres: () => pool.query('SELECT 1') }. */
  healthChecks: Record<string, HealthCheck>;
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

  return app;
}
