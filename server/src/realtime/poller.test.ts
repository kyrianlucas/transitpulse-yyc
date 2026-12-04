import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedUpdate } from '@transitpulse/shared';
import { buildFeed } from './__fixtures__/buildFeed.js';
import { FeedPoller, nextDelayMs } from './poller.js';

const INTERVAL = 30_000;

function vehicleFeed(timestamp: number): Uint8Array {
  return buildFeed(timestamp, [
    {
      id: 'e1',
      vehicle: {
        trip: { tripId: 'T1' },
        vehicle: { id: 'bus-1' },
        position: { latitude: 51, longitude: -114 },
      },
    },
  ]);
}

/** Only follow the vehicle positions feed so each test is easy to read. */
function makePoller(fetchImpl: typeof fetch) {
  const updates: FeedUpdate[] = [];
  const errors: { message: string; retryInMs: number }[] = [];
  const unchanged: number[] = [];
  const poller = new FeedPoller({
    urls: { vehiclePositions: 'https://example.com/vp.pb' },
    intervalMs: INTERVAL,
    maxBackoffMs: 120_000,
    fetchImpl,
    onUpdate: (u) => void updates.push(u),
    onError: (_kind, e, retryInMs) => void errors.push({ message: e.message, retryInMs }),
    onUnchanged: (_kind, ts) => void unchanged.push(ts),
  });
  return { poller, updates, errors, unchanged };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('nextDelayMs', () => {
  it('doubles the wait after each failure, up to a cap', () => {
    expect(nextDelayMs(30_000, 0, 300_000)).toBe(30_000);
    expect(nextDelayMs(30_000, 1, 300_000)).toBe(60_000);
    expect(nextDelayMs(30_000, 2, 300_000)).toBe(120_000);
    expect(nextDelayMs(30_000, 10, 300_000)).toBe(300_000);
  });
});

describe('FeedPoller', () => {
  it('downloads right away, then again every interval', async () => {
    let ts = 1000;
    const fetchImpl = vi.fn(async () => new Response(vehicleFeed(ts++)));
    const { poller, updates } = makePoller(fetchImpl);

    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ kind: 'vehiclePositions', feedTimestamp: 1000 });

    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(updates).toHaveLength(2);

    poller.stop();
  });

  it('skips a feed whose timestamp has not changed', async () => {
    const fetchImpl = vi.fn(async () => new Response(vehicleFeed(1000)));
    const { poller, updates, unchanged } = makePoller(fetchImpl);

    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(INTERVAL);

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(updates).toHaveLength(1);
    expect(unchanged).toEqual([1000]);
    poller.stop();
  });

  it('backs off after failures and recovers after a success', async () => {
    let call = 0;
    const fetchImpl = vi.fn(async () => {
      call++;
      if (call <= 2) return new Response('down', { status: 503 });
      return new Response(vehicleFeed(1000 + call));
    });
    const { poller, updates, errors } = makePoller(fetchImpl);

    poller.start();
    await vi.advanceTimersByTimeAsync(0); // 1st try fails
    expect(errors).toEqual([{ message: expect.stringMatching(/503/), retryInMs: 60_000 }]);

    await vi.advanceTimersByTimeAsync(59_999);
    expect(fetchImpl).toHaveBeenCalledTimes(1); // still waiting: not hammering the server
    await vi.advanceTimersByTimeAsync(1); // 2nd try fails
    expect(errors[1]?.retryInMs).toBe(120_000);

    await vi.advanceTimersByTimeAsync(120_000); // 3rd try succeeds
    expect(updates).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(INTERVAL); // back to the normal 30 s rhythm
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    poller.stop();
  });

  it('retries the same feed if saving it failed', async () => {
    const fetchImpl = vi.fn(async () => new Response(vehicleFeed(1000)));
    let saveAttempts = 0;
    const poller = new FeedPoller({
      urls: { vehiclePositions: 'https://example.com/vp.pb' },
      intervalMs: INTERVAL,
      fetchImpl,
      onUpdate: () => {
        saveAttempts++;
        if (saveAttempts === 1) throw new Error('Redis is down');
      },
    });

    poller.start();
    await vi.advanceTimersByTimeAsync(0); // save fails
    await vi.advanceTimersByTimeAsync(60_000); // backoff, then same feed again

    expect(saveAttempts).toBe(2); // not skipped as "unchanged"
    poller.stop();
  });

  it('treats a garbage response as an error, not a crash', async () => {
    const fetchImpl = vi.fn(async () => new Response('<html>maintenance</html>'));
    const { poller, updates, errors } = makePoller(fetchImpl);

    poller.start();
    await vi.advanceTimersByTimeAsync(0);

    expect(updates).toHaveLength(0);
    expect(errors[0]?.message).toMatch(/decode/i);
    poller.stop();
  });

  it('stops polling after stop()', async () => {
    let ts = 1000;
    const fetchImpl = vi.fn(async () => new Response(vehicleFeed(ts++)));
    const { poller } = makePoller(fetchImpl);

    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    poller.stop();
    await vi.advanceTimersByTimeAsync(INTERVAL * 5);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
