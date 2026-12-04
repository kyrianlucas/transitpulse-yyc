import type { Redis } from 'ioredis';

/**
 * The few Redis operations we use, behind a small interface.
 *
 * The real app passes in Redis; tests pass in an in-memory version.
 * This is the same dependency-injection idea as createApp's health checks.
 */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  /** Store a value that disappears automatically after `ttlSeconds`. */
  setWithTtl(key: string, value: string, ttlSeconds: number): Promise<void>;
  /** Tell anyone listening on `channel` that something changed (Redis pub/sub). */
  publish(channel: string, message: string): Promise<void>;
}

export function redisKeyValue(redis: Redis): KeyValueStore {
  return {
    get: (key) => redis.get(key),
    setWithTtl: async (key, value, ttlSeconds) => {
      await redis.set(key, value, 'EX', ttlSeconds);
    },
    publish: async (channel, message) => {
      await redis.publish(channel, message);
    },
  };
}

/** In-memory stand-in for tests. `now` lets tests move time forward to check expiry. */
export function memoryKeyValue(now: () => number = Date.now) {
  const values = new Map<string, { value: string; expiresAt: number }>();
  const published: { channel: string; message: string }[] = [];

  const store: KeyValueStore = {
    get: async (key) => {
      const entry = values.get(key);
      if (!entry || entry.expiresAt <= now()) return null;
      return entry.value;
    },
    setWithTtl: async (key, value, ttlSeconds) => {
      values.set(key, { value, expiresAt: now() + ttlSeconds * 1000 });
    },
    publish: async (channel, message) => {
      published.push({ channel, message });
    },
  };
  return { store, published };
}
