import GtfsRealtimeBindings from 'gtfs-realtime-bindings';

const { transit_realtime } = GtfsRealtimeBindings;

/**
 * Test helper: write a feed as a plain object and get back real protobuf bytes,
 * exactly like the City's server would send. This lets tests cover edge cases
 * (missing fields, cancelled trips, ...) without waiting for them to happen live.
 */
export function buildFeed(timestamp: number, entity: Record<string, unknown>[]): Uint8Array {
  const message = transit_realtime.FeedMessage.fromObject({
    header: { gtfsRealtimeVersion: '2.0', incrementality: 'FULL_DATASET', timestamp },
    entity,
  });
  return transit_realtime.FeedMessage.encode(message).finish();
}
