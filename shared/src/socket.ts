import type { AlertsSnapshot, VehiclesSnapshot } from './api.js';
import type { GhostReport } from './ghosts.js';

/**
 * The messages that travel over the Socket.IO connection.
 * Socket.IO's TypeScript support uses these to check event names and payloads
 * on BOTH ends: a typo like socket.on('vehicle', ...) becomes a compile error.
 */
export interface ServerToClientEvents {
  /** The full set of live vehicles. Sent on connect and after every worker update. */
  vehicles: (snapshot: VehiclesSnapshot) => void;
  alerts: (snapshot: AlertsSnapshot) => void;
  /** The latest ghost bus check, after every vehicle update. */
  ghosts: (report: GhostReport) => void;
}

/** The browser doesn't send anything yet. */
export type ClientToServerEvents = Record<string, never>;
