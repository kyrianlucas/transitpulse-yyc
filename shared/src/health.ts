/** Whether one backing service (Postgres, Redis, ...) answered its health check. */
export type ServiceState = 'up' | 'down';

/** The JSON body returned by GET /api/health. */
export interface HealthResponse {
  status: 'ok' | 'degraded';
  services: Record<string, ServiceState>;
  /** ISO 8601 time the check ran. */
  checkedAt: string;
}
