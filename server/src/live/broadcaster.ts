import type { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '@transitpulse/shared';
import { LIVE_UPDATES_CHANNEL, type LiveStore, type LiveUpdateMessage } from './liveStore.js';

export type LiveServer = Server<ClientToServerEvents, ServerToClientEvents>;

/**
 * Subscribe to a pub/sub channel. Returns a function that unsubscribes.
 * In production this wraps a Redis connection; tests pass a simple fake.
 */
export type Subscribe = (
  channel: string,
  onMessage: (message: string) => void,
) => Promise<() => Promise<void>>;

/**
 * Pushes live data to every connected browser.
 *
 * Without this, each browser would have to ask "anything new?" every few
 * seconds (polling). Instead, the worker announces new data on a Redis channel,
 * we hear it here, and we push it to everyone at once over their open
 * WebSocket connection. One update from the worker, hundreds of browsers updated.
 *
 *   worker --publish--> Redis --message--> broadcaster --emit--> browsers
 */
export async function startBroadcaster(options: {
  io: LiveServer;
  store: LiveStore;
  subscribe: Subscribe;
  onError?: (err: unknown) => void;
}): Promise<() => Promise<void>> {
  const { io, store, subscribe, onError = () => {} } = options;

  // A browser that just opened the page gets the current data straight away,
  // instead of staring at an empty map for up to 30 seconds.
  io.on('connection', async (socket) => {
    try {
      const [vehicles, alerts, ghosts] = await Promise.all([
        store.getVehicles(),
        store.getAlerts(),
        store.getGhosts(),
      ]);
      if (vehicles) socket.emit('vehicles', vehicles);
      if (alerts) socket.emit('alerts', alerts);
      if (ghosts) socket.emit('ghosts', ghosts);
    } catch (err) {
      onError(err);
    }
  });

  return subscribe(LIVE_UPDATES_CHANNEL, async (raw) => {
    try {
      const message = JSON.parse(raw) as LiveUpdateMessage;
      if (message.kind === 'vehiclePositions') {
        const snapshot = await store.getVehicles();
        if (snapshot) io.emit('vehicles', snapshot);
      } else if (message.kind === 'alerts') {
        const snapshot = await store.getAlerts();
        if (snapshot) io.emit('alerts', snapshot);
      } else if (message.kind === 'ghosts') {
        const report = await store.getGhosts();
        if (report) io.emit('ghosts', report);
      }
      // Trip updates are large (~1 MB) and only the server needs them (Phases 5-7).
    } catch (err) {
      onError(err);
    }
  });
}
