import { Router } from 'express';
import { z } from 'zod';
import { ROUTE_TYPE, type LiveResponse, type LiveSnapshot } from '@transitpulse/shared';
import type { LiveStore } from '../live/liveStore.js';
import { parseQuery, routeParam } from './validate.js';

/** Endpoints that serve live data from Redis. */
export function liveRouter(store: LiveStore, now: () => number = Date.now): Router {
  const router = Router();

  function respond<T>(snapshot: LiveSnapshot<T>, data: T[]): LiveResponse<T> {
    return {
      feedTimestamp: snapshot.feedTimestamp,
      fetchedAt: snapshot.fetchedAt,
      ageSeconds: Math.max(0, Math.round(now() / 1000) - snapshot.feedTimestamp),
      data,
    };
  }

  const noData = { error: 'No live data yet. Is the worker running? (npm run dev:worker)' };

  /** GET /api/vehicles?route=3&type=bus */
  router.get('/vehicles', async (req, res) => {
    const query = parseQuery(
      req,
      z.object({
        route: routeParam.optional(),
        type: z.enum(['bus', 'ctrain']).optional(),
      }),
    );
    const snapshot = await store.getVehicles();
    if (!snapshot) return void res.status(503).json(noData);

    let vehicles = snapshot.data;
    if (query.route) vehicles = vehicles.filter((v) => v.routeShortName === query.route);
    if (query.type) {
      const wanted = query.type === 'bus' ? ROUTE_TYPE.BUS : ROUTE_TYPE.CTRAIN;
      vehicles = vehicles.filter((v) => v.routeType === wanted);
    }
    // Live data changes every 30 s: tell browsers and proxies not to cache it.
    res.set('Cache-Control', 'no-store').json(respond(snapshot, vehicles));
  });

  /** GET /api/alerts?route=201 */
  router.get('/alerts', async (req, res) => {
    const query = parseQuery(req, z.object({ route: routeParam.optional() }));
    const snapshot = await store.getAlerts();
    if (!snapshot) return void res.status(503).json(noData);

    const alerts = query.route
      ? snapshot.data.filter((a) => a.routeIds.includes(query.route as string))
      : snapshot.data;
    res.set('Cache-Control', 'no-store').json(respond(snapshot, alerts));
  });

  /** GET /api/ghosts?route=3: the latest ghost bus check. */
  router.get('/ghosts', async (req, res) => {
    const query = parseQuery(req, z.object({ route: routeParam.optional() }));
    const report = await store.getGhosts();
    if (!report) return void res.status(503).json(noData);

    const ghosts = query.route
      ? report.ghosts.filter((g) => g.routeShortName === query.route)
      : report.ghosts;
    res.set('Cache-Control', 'no-store').json({ ...report, ghosts });
  });

  return router;
}
