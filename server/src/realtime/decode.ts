import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import type {
  ServiceAlert,
  StopTimePrediction,
  TripUpdate,
  VehiclePosition,
} from '@transitpulse/shared';

const { transit_realtime } = GtfsRealtimeBindings;

/*
 * Protobuf is a compact binary format: the .pb files are not readable text.
 * `FeedMessage.decode` turns the bytes into objects, then `toObject` turns those
 * into plain JavaScript objects that only contain the fields actually present.
 *
 * The Raw* interfaces below describe the parts of that plain object we read.
 * They are deliberately loose (everything optional) because real feeds often
 * leave fields out: Calgary's vehicle positions have no routeId, for example.
 */

interface RawTranslatedString {
  translation?: { text?: string; language?: string }[];
}

interface RawTripDescriptor {
  tripId?: string;
  routeId?: string;
  scheduleRelationship?: string;
}

interface RawStopTimeEvent {
  time?: number;
}

interface RawEntity {
  id?: string;
  vehicle?: {
    trip?: RawTripDescriptor;
    vehicle?: { id?: string; label?: string };
    position?: { latitude?: number; longitude?: number; bearing?: number };
    timestamp?: number;
  };
  tripUpdate?: {
    trip?: RawTripDescriptor;
    vehicle?: { id?: string };
    stopTimeUpdate?: {
      stopSequence?: number;
      stopId?: string;
      arrival?: RawStopTimeEvent;
      departure?: RawStopTimeEvent;
      scheduleRelationship?: string;
    }[];
  };
  alert?: {
    activePeriod?: { start?: number; end?: number }[];
    informedEntity?: { routeId?: string; stopId?: string }[];
    effect?: string;
    headerText?: RawTranslatedString;
    descriptionText?: RawTranslatedString;
  };
}

export interface RawFeed {
  header: { timestamp?: number };
  entity?: RawEntity[];
}

export class FeedDecodeError extends Error {
  override name = 'FeedDecodeError';
}

/** Bytes in, plain object out. Throws FeedDecodeError for anything that is not a valid feed. */
export function decodeFeed(bytes: Uint8Array): RawFeed {
  let feed: RawFeed;
  try {
    const message = transit_realtime.FeedMessage.decode(bytes);
    // longs: Number turns 64-bit timestamps into normal numbers (safe until the year 285,000).
    feed = transit_realtime.FeedMessage.toObject(message, {
      longs: Number,
      enums: String,
    }) as RawFeed;
  } catch (err) {
    throw new FeedDecodeError(`Could not decode GTFS-Realtime feed: ${(err as Error).message}`);
  }
  if (!feed.header?.timestamp) {
    throw new FeedDecodeError('Feed has no header timestamp');
  }
  return feed;
}

export function feedTimestamp(feed: RawFeed): number {
  return feed.header.timestamp ?? 0;
}

/**
 * Calgary sends `time: -1` for "no prediction" (e.g. the arrival at the first stop).
 * Treat zero, negative or missing times as "unknown".
 */
function validTime(event: RawStopTimeEvent | undefined): number | null {
  const time = event?.time;
  return typeof time === 'number' && time > 0 ? time : null;
}

const DAY_SECONDS = 86_400;

/**
 * Calgary's trip-updates feed often dates its predictions one day too late
 * (likely it picks the service date in UTC, which is "tomorrow" after 6 p.m. in
 * Calgary). A prediction is always about the next few hours, never a day away,
 * so we move each time by whole days to whichever day is closest to the
 * feed's own clock. Correct times are unchanged.
 */
export function fixDayShift(time: number | null, feedTime: number): number | null {
  if (time === null) return null;
  const days = Math.round((time - feedTime) / DAY_SECONDS);
  return time - days * DAY_SECONDS;
}

function nonEmpty(value: string | undefined): string | null {
  return value ? value : null;
}

export function parseVehiclePositions(feed: RawFeed): VehiclePosition[] {
  const fallbackTime = feedTimestamp(feed);
  const vehicles: VehiclePosition[] = [];

  for (const entity of feed.entity ?? []) {
    const v = entity.vehicle;
    const lat = v?.position?.latitude;
    const lon = v?.position?.longitude;
    // A vehicle without a position can't go on a map, so we skip it.
    if (!v || typeof lat !== 'number' || typeof lon !== 'number') continue;

    vehicles.push({
      vehicleId: v.vehicle?.id ?? v.vehicle?.label ?? entity.id ?? 'unknown',
      tripId: nonEmpty(v.trip?.tripId),
      routeId: nonEmpty(v.trip?.routeId),
      lat,
      lon,
      bearing: typeof v.position?.bearing === 'number' ? v.position.bearing : null,
      timestamp: v.timestamp && v.timestamp > 0 ? v.timestamp : fallbackTime,
    });
  }
  return vehicles;
}

export function parseTripUpdates(feed: RawFeed): TripUpdate[] {
  const updates: TripUpdate[] = [];
  const now = feedTimestamp(feed);

  for (const entity of feed.entity ?? []) {
    const tu = entity.tripUpdate;
    const tripId = tu?.trip?.tripId;
    if (!tu || !tripId) continue;

    const stopTimeUpdates: StopTimePrediction[] = (tu.stopTimeUpdate ?? []).map((stu) => ({
      stopId: nonEmpty(stu.stopId),
      stopSequence: typeof stu.stopSequence === 'number' ? stu.stopSequence : null,
      arrivalTime: fixDayShift(validTime(stu.arrival), now),
      departureTime: fixDayShift(validTime(stu.departure), now),
      skipped: stu.scheduleRelationship === 'SKIPPED',
    }));

    updates.push({
      tripId,
      routeId: nonEmpty(tu.trip?.routeId),
      vehicleId: nonEmpty(tu.vehicle?.id),
      canceled: tu.trip?.scheduleRelationship === 'CANCELED',
      stopTimeUpdates,
    });
  }
  return updates;
}

/** Turn the feed's small HTML snippets into readable plain text. */
export function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

function englishText(value: RawTranslatedString | undefined): string {
  const translations = value?.translation ?? [];
  const english = translations.find((t) => !t.language || t.language.startsWith('en'));
  return (english ?? translations[0])?.text ?? '';
}

export function parseAlerts(feed: RawFeed): ServiceAlert[] {
  const alerts: ServiceAlert[] = [];

  for (const entity of feed.entity ?? []) {
    const a = entity.alert;
    if (!a) continue;

    const rawDescription = englishText(a.descriptionText);
    const description = htmlToText(rawDescription);
    // Calgary leaves the header empty and puts the title in the first line of the description.
    const header = htmlToText(englishText(a.headerText)) || description.split('\n')[0] || '';
    // Calgary also hides the effect in the HTML: <div data-effect="DETOUR">.
    const effectInHtml = /data-effect="([A-Z_]+)"/.exec(rawDescription)?.[1];
    const effect =
      a.effect && a.effect !== 'UNKNOWN_EFFECT' ? a.effect : (effectInHtml ?? a.effect ?? null);

    const informed = a.informedEntity ?? [];
    alerts.push({
      id: entity.id ?? header,
      header,
      description,
      effect,
      activePeriods: (a.activePeriod ?? []).map((p) => ({
        start: p.start ?? null,
        end: p.end ?? null,
      })),
      routeIds: [...new Set(informed.flatMap((e) => (e.routeId ? [e.routeId] : [])))],
      stopIds: [...new Set(informed.flatMap((e) => (e.stopId ? [e.stopId] : [])))],
    });
  }
  return alerts;
}
