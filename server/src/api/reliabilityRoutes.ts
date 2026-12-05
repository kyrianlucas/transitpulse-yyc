import { Router } from 'express';
import { z } from 'zod';
import type { Reliability } from '../history/stats.js';
import { parseInput, parseQuery, routeParam } from './validate.js';

/** How many days of history to add up: the last 4 weeks unless asked otherwise. */
const daysQuery = z.object({
  days: z.coerce.number().int().min(1).max(90).default(28),
});

/** Endpoints for route reliability, worked out from recorded history. */
export function reliabilityRouter(reliability: Reliability, now: () => number = Date.now): Router {
  const router = Router();
  const nowSeconds = () => Math.floor(now() / 1000);

  /** GET /api/reliability?days=28: every route's on-time %, average delay and ghosts. */
  router.get('/reliability', async (req, res) => {
    const { days } = parseQuery(req, daysQuery);
    // The numbers change slowly (they cover weeks), so a minute of caching is fine.
    res
      .set('Cache-Control', 'public, max-age=60')
      .json(await reliability.overview(days, nowSeconds()));
  });

  /** GET /api/reliability/3?days=28: one route, by day of week and hour. */
  router.get('/reliability/:route', async (req, res) => {
    const { route, days } = parseInput(
      { ...req.query, route: req.params.route },
      daysQuery.extend({ route: routeParam }),
    );
    res
      .set('Cache-Control', 'public, max-age=60')
      .json(await reliability.forRoute(route, days, nowSeconds()));
  });

  return router;
}
