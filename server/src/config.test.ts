import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const validEnv = {
  DATABASE_URL: 'postgres://user:pass@localhost:5433/db',
  REDIS_URL: 'redis://localhost:6380',
  GTFS_STATIC_URL: 'https://example.com/gtfs.zip',
  GTFS_RT_VEHICLE_POSITIONS_URL: 'https://example.com/vp.pb',
  GTFS_RT_TRIP_UPDATES_URL: 'https://example.com/tu.pb',
  GTFS_RT_ALERTS_URL: 'https://example.com/alerts.pb',
};

describe('loadConfig', () => {
  it('uses sensible defaults for optional settings', () => {
    const config = loadConfig(validEnv);
    expect(config.PORT).toBe(4000);
    expect(config.POLL_INTERVAL_SECONDS).toBe(30);
    expect(config.LOG_LEVEL).toBe('info');
  });

  it('turns numeric strings from .env into numbers', () => {
    const config = loadConfig({ ...validEnv, PORT: '5000', POLL_INTERVAL_SECONDS: '60' });
    expect(config.PORT).toBe(5000);
    expect(config.POLL_INTERVAL_SECONDS).toBe(60);
  });

  it('names the missing setting in the error', () => {
    const { DATABASE_URL: _removed, ...withoutDb } = validEnv;
    expect(() => loadConfig(withoutDb)).toThrow(/DATABASE_URL/);
  });

  it('refuses to poll faster than the feeds update', () => {
    expect(() => loadConfig({ ...validEnv, POLL_INTERVAL_SECONDS: '5' })).toThrow(
      /POLL_INTERVAL_SECONDS/,
    );
  });
});
