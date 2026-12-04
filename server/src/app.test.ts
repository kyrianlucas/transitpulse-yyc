import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';

const up = () => Promise.resolve();
const down = () => Promise.reject(new Error('connection refused'));

describe('GET /api/health', () => {
  it('returns 200 and "ok" when every service is up', async () => {
    const app = createApp({ healthChecks: { postgres: up, redis: up } });

    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.services).toEqual({ postgres: 'up', redis: 'up' });
  });

  it('returns 503 and names the service that is down', async () => {
    const app = createApp({ healthChecks: { postgres: up, redis: down } });

    const res = await request(app).get('/api/health');

    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
    expect(res.body.services.redis).toBe('down');
  });

  it('returns 404 for unknown routes', async () => {
    const app = createApp({ healthChecks: {} });
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
  });
});
