import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { AlertsSnapshot, LiveVehicle, RouteSummary, StopSummary } from '@transitpulse/shared';
import { createApp, type AppDeps } from './app.js';
import type { StopArrivals } from './arrivals/service.js';
import type { Catalog } from './gtfs/catalog.js';
import type { Reliability } from './history/stats.js';
import { memoryKeyValue } from './live/keyValue.js';
import { createLiveStore } from './live/liveStore.js';

const up = () => Promise.resolve();
const down = () => Promise.reject(new Error('connection refused'));

const NOW_SECONDS = 2000;

const bus = (vehicleId: string, route: string, routeType = 3): LiveVehicle => ({
  vehicleId,
  tripId: `trip-${vehicleId}`,
  routeId: `${route}-1`,
  lat: 51,
  lon: -114,
  bearing: null,
  timestamp: 1980,
  routeShortName: route,
  routeType,
  headsign: null,
  blockId: null,
});

const STOP: StopSummary = {
  stopId: '1700',
  stopCode: '1700',
  name: 'Hidden Creek',
  lat: 51.15,
  lon: -114.1,
};

const fakeCatalog: Catalog = {
  listRoutes: async (): Promise<RouteSummary[]> => [
    { shortName: '3', longName: 'Sandstone/Elbow Dr SW', routeType: 3, color: null },
  ],
  searchStops: async (q) => (q.toLowerCase().includes('hidden') ? [STOP] : []),
  getStop: async (id) => (id === '1700' ? STOP : null),
};

const EMPTY_STATS = {
  arrivals: 0,
  onTimePct: null,
  earlyPct: null,
  latePct: null,
  avgDelaySeconds: null,
  tripsChecked: 0,
  ghostTrips: 0,
  ghostPct: null,
  canceledTrips: 0,
};

const fakeReliability: Reliability = {
  atHour: async () => [],
  overview: async (days, now) => ({
    days,
    from: now - days * 86_400,
    to: now,
    routes: [{ route: '3', ...EMPTY_STATS, arrivals: 10, onTimePct: 80 }],
  }),
  forRoute: async (route, days, now) => ({
    route,
    days,
    from: now - days * 86_400,
    to: now,
    overall: EMPTY_STATS,
    cells: [],
  }),
};

const fakeArrivals: StopArrivals = {
  forStop: async (stopId, limit = 10) =>
    stopId === '1700'
      ? {
          stop: STOP,
          now: NOW_SECONDS,
          predictionsFeedTimestamp: 1970,
          arrivals: Array.from({ length: limit }, (_, i) => ({
            tripId: `T${i}`,
            routeShortName: '3',
            headsign: null,
            scheduledAt: NOW_SECONDS + i * 600,
            expectedAt: NOW_SECONDS + i * 600,
            delaySeconds: null,
            status: 'scheduled' as const,
            noBusTracked: false,
          })),
          reliability: { hour: 8, dayType: 'weekday' as const, days: 28, routes: [] },
        }
      : null,
};

function makeApp(overrides: Partial<AppDeps> = {}) {
  const liveStore = createLiveStore(memoryKeyValue().store);
  const app = createApp({
    healthChecks: {},
    liveStore,
    catalog: fakeCatalog,
    reliability: fakeReliability,
    stopArrivals: fakeArrivals,
    now: () => NOW_SECONDS * 1000,
    ...overrides,
  });
  return { app, liveStore };
}

describe('GET /api/health', () => {
  it('returns 200 and "ok" when every service is up', async () => {
    const { app } = makeApp({ healthChecks: { postgres: up, redis: up } });

    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.services).toEqual({ postgres: 'up', redis: 'up' });
  });

  it('returns 503 and names the service that is down', async () => {
    const { app } = makeApp({ healthChecks: { postgres: up, redis: down } });

    const res = await request(app).get('/api/health');

    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
    expect(res.body.services.redis).toBe('down');
  });
});

describe('GET /api/vehicles', () => {
  it('says the worker is not running when there is no live data', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/vehicles');
    expect(res.status).toBe(503);
    expect(res.body.error).toMatch(/worker/);
  });

  it('returns all vehicles with how old the data is', async () => {
    const { app, liveStore } = makeApp();
    await liveStore.saveVehicles({
      feedTimestamp: 1970,
      fetchedAt: 1990,
      data: [bus('a', '3'), bus('b', '201', 0)],
    });

    const res = await request(app).get('/api/vehicles');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.ageSeconds).toBe(30);
    expect(res.body.data).toHaveLength(2);
  });

  it('filters by route number and by vehicle type', async () => {
    const { app, liveStore } = makeApp();
    await liveStore.saveVehicles({
      feedTimestamp: 1970,
      fetchedAt: 1990,
      data: [bus('a', '3'), bus('b', '3'), bus('c', '201', 0)],
    });

    const byRoute = await request(app).get('/api/vehicles?route=3');
    expect(byRoute.body.data.map((v: LiveVehicle) => v.vehicleId)).toEqual(['a', 'b']);

    const trains = await request(app).get('/api/vehicles?type=ctrain');
    expect(trains.body.data.map((v: LiveVehicle) => v.vehicleId)).toEqual(['c']);
  });

  it('rejects bad input with a 400 and a helpful message', async () => {
    const { app } = makeApp();

    const res = await request(app).get('/api/vehicles?route=3;DROP TABLE');

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/route/);
  });
});

describe('GET /api/alerts', () => {
  it('filters alerts by route', async () => {
    const { app, liveStore } = makeApp();
    const alerts: AlertsSnapshot = {
      feedTimestamp: 1970,
      fetchedAt: 1990,
      data: [
        {
          id: 'A1',
          header: 'Detour',
          description: '',
          effect: 'DETOUR',
          activePeriods: [],
          routeIds: ['3'],
          stopIds: [],
        },
        {
          id: 'A2',
          header: 'Elevator',
          description: '',
          effect: null,
          activePeriods: [],
          routeIds: ['201'],
          stopIds: [],
        },
      ],
    };
    await liveStore.saveAlerts(alerts);

    const res = await request(app).get('/api/alerts?route=201');

    expect(res.body.data.map((a: { id: string }) => a.id)).toEqual(['A2']);
  });
});

describe('GET /api/ghosts', () => {
  it('returns the latest ghost check, optionally for one route', async () => {
    const { app, liveStore } = makeApp();
    const ghost = (tripId: string, route: string) => ({
      tripId,
      routeShortName: route,
      headsign: null,
      startTime: 1000,
      endTime: 3000,
      missingSince: 1500,
      expectedLat: 51,
      expectedLon: -114,
    });
    await liveStore.saveGhosts({
      checkedAt: 1970,
      scheduled: 280,
      tracked: 270,
      covered: 5,
      canceled: 1,
      pending: 2,
      finishedEarly: 0,
      ghosts: [ghost('G1', '6'), ghost('G2', '302')],
    });

    const all = await request(app).get('/api/ghosts');
    expect(all.body).toMatchObject({ scheduled: 280, tracked: 270 });
    expect(all.body.ghosts).toHaveLength(2);

    const one = await request(app).get('/api/ghosts?route=302');
    expect(one.body.ghosts.map((g: { tripId: string }) => g.tripId)).toEqual(['G2']);
  });

  it('says the worker is not running when there is no ghost check yet', async () => {
    const { app } = makeApp();
    expect((await request(app).get('/api/ghosts')).status).toBe(503);
  });
});

describe('timetable endpoints', () => {
  it('GET /api/routes lists routes and lets browsers cache it', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/routes');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    expect(res.body[0].shortName).toBe('3');
  });

  it('GET /api/stops?q= searches stops', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/stops?q=hidden');
    expect(res.body).toEqual([STOP]);
  });

  it('GET /api/stops needs at least 2 characters', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/stops?q=h');
    expect(res.status).toBe(400);
  });

  it('GET /api/stops/:id returns 404 for an unknown stop', async () => {
    const { app } = makeApp();
    expect((await request(app).get('/api/stops/1700')).body).toEqual(STOP);
    expect((await request(app).get('/api/stops/nope')).status).toBe(404);
  });
});

describe('reliability endpoints', () => {
  it('GET /api/reliability covers the last 28 days by default', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/reliability');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ days: 28, to: NOW_SECONDS, from: NOW_SECONDS - 28 * 86_400 });
    expect(res.body.routes[0]).toMatchObject({ route: '3', onTimePct: 80 });
  });

  it('GET /api/reliability/:route takes ?days= and checks the route number', async () => {
    const { app } = makeApp();
    const ok = await request(app).get('/api/reliability/302?days=7');
    expect(ok.body).toMatchObject({ route: '302', days: 7 });

    expect((await request(app).get('/api/reliability/3?days=999')).status).toBe(400);
    expect((await request(app).get('/api/reliability/3;drop')).status).toBe(400);
  });
});

describe('GET /api/stops/:stopId/arrivals', () => {
  it('returns the next arrivals, never cached, with a limit', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/stops/1700/arrivals?limit=3');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.arrivals).toHaveLength(3);
  });

  it('returns 404 for an unknown stop and 400 for bad input', async () => {
    const { app } = makeApp();
    expect((await request(app).get('/api/stops/9999/arrivals')).status).toBe(404);
    expect((await request(app).get('/api/stops/1700/arrivals?limit=500')).status).toBe(400);
    expect((await request(app).get('/api/stops/a%20b/arrivals')).status).toBe(400);
  });
});

describe('errors', () => {
  it('returns JSON 404 for unknown API routes', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Not found' });
  });

  it('hides internal error details from the browser but logs them', async () => {
    const logError = vi.fn();
    const brokenCatalog: Catalog = {
      ...fakeCatalog,
      listRoutes: () => Promise.reject(new Error('relation "gtfs_routes" does not exist')),
    };
    const { app } = makeApp({ catalog: brokenCatalog, logError });

    const res = await request(app).get('/api/routes');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Something went wrong' });
    expect(logError).toHaveBeenCalledOnce();
  });
});
