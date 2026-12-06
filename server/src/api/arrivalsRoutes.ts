import { Router } from 'express';
import { z } from 'zod';
import type { StopArrivals } from '../arrivals/service.js';
import { parseInput } from './validate.js';

const input = z.object({
  // Calgary stop IDs are numbers; allow letters, digits, - and _ to be safe.
  stopId: z.string().regex(/^[A-Za-z0-9_-]{1,20}$/, 'must be a stop ID like 9632'),
  limit: z.coerce.number().int().min(1).max(30).default(10),
});

/** GET /api/stops/:stopId/arrivals?limit=10: the next buses at a stop. */
export function arrivalsRouter(stopArrivals: StopArrivals): Router {
  const router = Router();

  router.get('/stops/:stopId/arrivals', async (req, res) => {
    const { stopId, limit } = parseInput({ ...req.query, stopId: req.params.stopId }, input);
    const result = await stopArrivals.forStop(stopId, limit);
    if (!result) return void res.status(404).json({ error: 'Stop not found' });
    // Live data: never let a browser or proxy reuse an old answer.
    res.set('Cache-Control', 'no-store').json(result);
  });

  return router;
}
