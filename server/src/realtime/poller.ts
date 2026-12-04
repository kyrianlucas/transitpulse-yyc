import type { FeedKind, FeedUpdate } from '@transitpulse/shared';
import {
  decodeFeed,
  feedTimestamp,
  parseAlerts,
  parseTripUpdates,
  parseVehiclePositions,
  type RawFeed,
} from './decode.js';
import { fetchFeed } from './fetchFeed.js';

export interface PollerOptions {
  /** URL for each feed we want to follow. */
  urls: Partial<Record<FeedKind, string>>;
  /** Normal time between downloads of the same feed. */
  intervalMs: number;
  /** Longest wait after repeated failures. */
  maxBackoffMs?: number;
  /** Called with fresh data. Not called when the feed hasn't changed since last time. */
  onUpdate: (update: FeedUpdate) => void | Promise<void>;
  /** Called when a download or decode fails. `retryInMs` says when we try again. */
  onError?: (kind: FeedKind, error: Error, retryInMs: number) => void;
  /** Called when the City hasn't published anything new since our last download. */
  onUnchanged?: (kind: FeedKind, feedTimestamp: number) => void;
  /** Injected in tests. */
  fetchImpl?: typeof fetch;
  now?: () => number;
}

/** Each feed is parsed with its own function into our own types. */
function toUpdate(kind: FeedKind, raw: RawFeed, fetchedAt: number): FeedUpdate {
  const base = { feedTimestamp: feedTimestamp(raw), fetchedAt };
  switch (kind) {
    case 'vehiclePositions':
      return { ...base, kind, data: parseVehiclePositions(raw) };
    case 'tripUpdates':
      return { ...base, kind, data: parseTripUpdates(raw) };
    case 'alerts':
      return { ...base, kind, data: parseAlerts(raw) };
  }
}

/**
 * How long to wait before the next try.
 * Healthy: the normal interval. After failures: double each time (30 s, 60 s, 120 s ...)
 * up to a cap, so we don't hammer a server that is already struggling.
 * This pattern is called "exponential backoff".
 */
export function nextDelayMs(intervalMs: number, failures: number, maxBackoffMs: number): number {
  if (failures === 0) return intervalMs;
  return Math.min(intervalMs * 2 ** failures, maxBackoffMs);
}

/**
 * Downloads each GTFS-Realtime feed on a timer.
 *
 * Each feed runs its own loop, so one slow or broken feed never delays the others.
 * We use setTimeout after each download finishes (not setInterval), so a slow
 * download can never overlap with the next one.
 */
export class FeedPoller {
  private readonly timers = new Map<FeedKind, ReturnType<typeof setTimeout>>();
  private readonly failures = new Map<FeedKind, number>();
  private readonly lastTimestamp = new Map<FeedKind, number>();
  private readonly abort = new AbortController();
  private running = false;

  constructor(private readonly options: PollerOptions) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    for (const [kind, url] of Object.entries(this.options.urls) as [FeedKind, string][]) {
      void this.poll(kind, url);
    }
  }

  stop(): void {
    this.running = false;
    this.abort.abort();
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  /** Download one feed once, then schedule the next download. */
  private async poll(kind: FeedKind, url: string): Promise<void> {
    const { intervalMs, maxBackoffMs = 5 * 60_000, fetchImpl } = this.options;
    const now = this.options.now ?? Date.now;

    try {
      const bytes = await fetchFeed(url, { fetchImpl, signal: this.abort.signal });
      const raw = decodeFeed(bytes);
      this.failures.set(kind, 0);

      const timestamp = feedTimestamp(raw);
      if (timestamp === this.lastTimestamp.get(kind)) {
        // Same data as last time: skip all the parsing and downstream work.
        this.options.onUnchanged?.(kind, timestamp);
      } else {
        await this.options.onUpdate(toUpdate(kind, raw, Math.floor(now() / 1000)));
        // Only remember this timestamp once onUpdate succeeded. If saving failed
        // (e.g. Redis was down), the next poll must try again, not skip it as "unchanged".
        this.lastTimestamp.set(kind, timestamp);
      }
    } catch (err) {
      if (!this.running) return; // we were stopped mid-download; that's not an error
      const failures = (this.failures.get(kind) ?? 0) + 1;
      this.failures.set(kind, failures);
      this.options.onError?.(kind, err as Error, nextDelayMs(intervalMs, failures, maxBackoffMs));
    }

    if (!this.running) return;
    const delay = nextDelayMs(intervalMs, this.failures.get(kind) ?? 0, maxBackoffMs);
    this.timers.set(
      kind,
      setTimeout(() => void this.poll(kind, url), delay),
    );
  }
}
