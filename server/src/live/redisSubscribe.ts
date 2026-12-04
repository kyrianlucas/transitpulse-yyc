import type { Redis } from 'ioredis';
import type { Subscribe } from './broadcaster.js';

/**
 * Redis rule: a connection that SUBSCRIBEs can't run normal commands any more.
 * So the subscriber gets its own connection, made by duplicating the main one.
 */
export function redisSubscribe(redis: Redis): Subscribe {
  return async (channel, onMessage) => {
    const subscriber = redis.duplicate();
    subscriber.on('message', (ch: string, message: string) => {
      if (ch === channel) onMessage(message);
    });
    await subscriber.subscribe(channel);
    return async () => {
      await subscriber.quit();
    };
  };
}
