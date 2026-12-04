import { z } from 'zod';

/**
 * Every setting the server needs, checked once at startup.
 * If something is missing or wrong we fail fast with a clear message,
 * instead of crashing later in a confusing place.
 */
const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  GTFS_STATIC_URL: z.string().url(),
  GTFS_RT_VEHICLE_POSITIONS_URL: z.string().url(),
  GTFS_RT_TRIP_UPDATES_URL: z.string().url(),
  GTFS_RT_ALERTS_URL: z.string().url(),
  // The feeds refresh every 30 s, so we never poll faster than that.
  POLL_INTERVAL_SECONDS: z.coerce.number().int().min(30).default(30),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration. Check your .env file:\n${problems}`);
  }
  return result.data;
}
