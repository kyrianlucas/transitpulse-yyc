import { Router } from 'express';
import { z } from 'zod';
import type { Catalog } from '../gtfs/catalog.js';
import { parseQuery } from './validate.js';

/** Endpoints that serve timetable data (routes and stops) from Postgres. */
export function catalogRouter(catalog: Catalog): Router {
  const router = Router();

  /** GET /api/routes: every route number, sorted 1, 2, 3 ... 201, 202. */
  router.get('/routes', async (_req, res) => {
    // The timetable changes a few times a year, so browsers may cache this for 5 minutes.
    res.set('Cache-Control', 'public, max-age=300').json(await catalog.listRoutes());
  });

  /** GET /api/stops?q=crowfoot  (name search or the stop number from the sign) */
  router.get('/stops', async (req, res) => {
    const { q } = parseQuery(
      req,
      z.object({ q: z.string().trim().min(2, 'type at least 2 characters').max(60) }),
    );
    res.json(await catalog.searchStops(q));
  });

  /** GET /api/stops/:stopId */
  router.get('/stops/:stopId', async (req, res) => {
    const stop = await catalog.getStop(req.params.stopId);
    if (!stop) return void res.status(404).json({ error: 'Stop not found' });
    res.json(stop);
  });

  return router;
}
