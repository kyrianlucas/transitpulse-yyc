import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  VehiclesSnapshot,
} from '@transitpulse/shared';
import { startBroadcaster, type LiveServer, type Subscribe } from './broadcaster.js';
import { memoryKeyValue } from './keyValue.js';
import { createLiveStore, LIVE_UPDATES_CHANNEL } from './liveStore.js';

/*
 * These tests start a real Socket.IO server on a random free port and connect a
 * real client to it, so they check the whole path a browser would use.
 * Only Redis is replaced, by an in-memory store and a fake pub/sub channel.
 */

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const snapshot = (feedTimestamp: number, count: number): VehiclesSnapshot => ({
  feedTimestamp,
  fetchedAt: feedTimestamp + 5,
  data: Array.from({ length: count }, (_, i) => ({
    vehicleId: `bus-${i}`,
    tripId: `T${i}`,
    routeId: '3-1',
    lat: 51,
    lon: -114,
    bearing: null,
    timestamp: feedTimestamp,
    routeShortName: '3',
    routeType: 3,
    headsign: null,
    blockId: null,
  })),
});

/** A fake pub/sub channel: tests call `publish` like the worker would. */
function fakePubSub() {
  const listeners = new Map<string, (message: string) => void>();
  const subscribe: Subscribe = async (channel, onMessage) => {
    listeners.set(channel, onMessage);
    return async () => void listeners.delete(channel);
  };
  const publish = (channel: string, message: string) => listeners.get(channel)?.(message);
  return { subscribe, publish, listeners };
}

/** Resolve once the client has connected. */
const connected = (client: Client) =>
  new Promise<void>((resolve) => client.on('connect', () => resolve()));

/** Resolve with the next `vehicles` event the client receives. */
const nextVehicles = (client: Client) =>
  new Promise<VehiclesSnapshot>((resolve) => client.once('vehicles', resolve));

let http: HttpServer;
let io: LiveServer;
const clients: Client[] = [];

async function setup() {
  const { store: kv } = memoryKeyValue();
  const store = createLiveStore(kv);
  const pubsub = fakePubSub();
  http = createServer();
  io = new Server(http);
  const stop = await startBroadcaster({ io, store, subscribe: pubsub.subscribe });
  await new Promise<void>((resolve) => http.listen(0, resolve));
  const { port } = http.address() as AddressInfo;

  const newClient = () => {
    const client: Client = connect(`http://localhost:${port}`, { transports: ['websocket'] });
    clients.push(client);
    return client;
  };
  return { store, pubsub, stop, newClient };
}

afterEach(async () => {
  for (const c of clients.splice(0)) c.disconnect();
  await io?.close();
});

describe('startBroadcaster', () => {
  it('sends the current vehicles to a browser as soon as it connects', async () => {
    const { store, newClient } = await setup();
    await store.saveVehicles(snapshot(1000, 3));

    const received = await nextVehicles(newClient());

    expect(received.feedTimestamp).toBe(1000);
    expect(received.data).toHaveLength(3);
  });

  it('pushes new vehicles to every connected browser when the worker publishes', async () => {
    const { store, pubsub, newClient } = await setup();
    const a = newClient();
    const b = newClient();
    await Promise.all([connected(a), connected(b)]);

    // The worker saves to Redis (here: the store), then announces it on the channel.
    await store.saveVehicles(snapshot(2000, 5));
    const [gotA, gotB] = [nextVehicles(a), nextVehicles(b)];
    pubsub.publish(
      LIVE_UPDATES_CHANNEL,
      JSON.stringify({ kind: 'vehiclePositions', feedTimestamp: 2000 }),
    );

    expect((await gotA).data).toHaveLength(5);
    expect((await gotB).feedTimestamp).toBe(2000);
  });

  it('pushes a new ghost report when the worker publishes one', async () => {
    const { store, pubsub, newClient } = await setup();
    const client = newClient();
    await connected(client);

    await store.saveGhosts({
      checkedAt: 3000,
      scheduled: 10,
      tracked: 9,
      covered: 0,
      canceled: 0,
      pending: 0,
      finishedEarly: 0,
      ghosts: [],
    });
    const got = new Promise<{ checkedAt: number }>((resolve) => client.once('ghosts', resolve));
    pubsub.publish(LIVE_UPDATES_CHANNEL, JSON.stringify({ kind: 'ghosts', feedTimestamp: 3000 }));

    expect((await got).checkedAt).toBe(3000);
  });

  it('ignores trip-update announcements (too big to send to browsers)', async () => {
    const { pubsub, newClient } = await setup();
    const client = newClient();
    await connected(client);
    let received = 0;
    client.on('vehicles', () => received++);

    pubsub.publish(LIVE_UPDATES_CHANNEL, JSON.stringify({ kind: 'tripUpdates', feedTimestamp: 1 }));
    await new Promise((r) => setTimeout(r, 50));

    expect(received).toBe(0);
  });

  it('reports a garbled message instead of crashing', async () => {
    const errors: unknown[] = [];
    const pubsub = fakePubSub();
    http = createServer();
    io = new Server(http);
    await startBroadcaster({
      io,
      store: createLiveStore(memoryKeyValue().store),
      subscribe: pubsub.subscribe,
      onError: (e) => errors.push(e),
    });

    pubsub.publish(LIVE_UPDATES_CHANNEL, 'not json');
    await new Promise((r) => setTimeout(r, 10));

    expect(errors).toHaveLength(1);
  });

  it('unsubscribes when stopped', async () => {
    const { pubsub, stop } = await setup();
    expect(pubsub.listeners.size).toBe(1);
    await stop();
    expect(pubsub.listeners.size).toBe(0);
  });
});
