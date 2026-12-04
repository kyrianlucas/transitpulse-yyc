import type { LiveSocket } from '../hooks/useLiveData.js';

/**
 * A pretend Socket.IO connection for tests.
 * The component registers listeners with `on`; the test plays the server by
 * calling `serverSends('vehicles', ...)` or `serverSends('connect')`.
 */
export function fakeSocket() {
  const listeners = new Map<string, ((payload?: unknown) => void)[]>();
  let disconnected = false;

  const socket = {
    on(event: string, listener: (payload?: unknown) => void) {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
      return socket;
    },
    disconnect() {
      disconnected = true;
      return socket;
    },
  };

  return {
    socket: socket as unknown as LiveSocket,
    connect: () => socket as unknown as LiveSocket,
    serverSends(event: string, payload?: unknown) {
      for (const listener of listeners.get(event) ?? []) listener(payload);
    },
    get disconnected() {
      return disconnected;
    },
  };
}
