import { useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  AlertsSnapshot,
  ClientToServerEvents,
  GhostReport,
  ServerToClientEvents,
  VehiclesSnapshot,
} from '@transitpulse/shared';

export type LiveSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
export type ConnectionStatus = 'connecting' | 'live' | 'offline';

/** Connects to the same site the page came from; Vite forwards /socket.io to the API in dev. */
export const connectLive = (): LiveSocket => io({ transports: ['websocket', 'polling'] });

export interface LiveData {
  vehicles: VehiclesSnapshot | null;
  alerts: AlertsSnapshot | null;
  /** The latest ghost bus check from the worker. */
  ghosts: GhostReport | null;
  status: ConnectionStatus;
}

/**
 * Opens one Socket.IO connection and keeps the latest vehicles, alerts and ghosts in state.
 * The server pushes new data; this hook never has to ask for it.
 *
 * `connect` is a parameter so tests can pass in a fake socket.
 */
export function useLiveData(connect: () => LiveSocket = connectLive): LiveData {
  const [vehicles, setVehicles] = useState<VehiclesSnapshot | null>(null);
  const [alerts, setAlerts] = useState<AlertsSnapshot | null>(null);
  const [ghosts, setGhosts] = useState<GhostReport | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');

  useEffect(() => {
    const socket = connect();
    socket.on('connect', () => setStatus('live'));
    // Socket.IO reconnects by itself; we just show that we're offline meanwhile.
    socket.on('disconnect', () => setStatus('offline'));
    socket.on('connect_error', () => setStatus('offline'));
    socket.on('vehicles', setVehicles);
    socket.on('alerts', setAlerts);
    socket.on('ghosts', setGhosts);
    // Cleanup: close the connection when the component goes away.
    return () => {
      socket.disconnect();
    };
  }, [connect]);

  return { vehicles, alerts, ghosts, status };
}
