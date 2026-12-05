import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildFeed } from './__fixtures__/buildFeed.js';
import {
  decodeFeed,
  FeedDecodeError,
  feedTimestamp,
  htmlToText,
  parseAlerts,
  fixDayShift,
  parseTripUpdates,
  parseVehiclePositions,
} from './decode.js';

const NOW = 1_796_348_490;

describe('decodeFeed', () => {
  it('reads the header timestamp', () => {
    const feed = decodeFeed(buildFeed(NOW, []));
    expect(feedTimestamp(feed)).toBe(NOW);
  });

  it('rejects bytes that are not a GTFS-Realtime feed', () => {
    const html = new TextEncoder().encode('<html>Service unavailable</html>');
    expect(() => decodeFeed(html)).toThrow(FeedDecodeError);
  });

  it('rejects a feed with no timestamp', () => {
    expect(() => decodeFeed(buildFeed(0, []))).toThrow(/timestamp/);
  });
});

describe('parseVehiclePositions', () => {
  it('maps a vehicle to our simple shape', () => {
    const feed = decodeFeed(
      buildFeed(NOW, [
        {
          id: 'e1',
          vehicle: {
            trip: { tripId: 'T1', routeId: '3' },
            vehicle: { id: '8638' },
            position: { latitude: 51.05, longitude: -114.07, bearing: 90 },
            timestamp: NOW - 20,
          },
        },
      ]),
    );

    expect(parseVehiclePositions(feed)).toEqual([
      {
        vehicleId: '8638',
        tripId: 'T1',
        routeId: '3',
        lat: expect.closeTo(51.05, 4),
        lon: expect.closeTo(-114.07, 4),
        bearing: 90,
        timestamp: NOW - 20,
      },
    ]);
  });

  it('handles the fields Calgary leaves out (route, bearing, vehicle time)', () => {
    const feed = decodeFeed(
      buildFeed(NOW, [
        {
          id: 'e1',
          vehicle: {
            trip: { tripId: 'T1' },
            vehicle: { id: '8638' },
            position: { latitude: 51.05, longitude: -114.07 },
          },
        },
      ]),
    );

    const [vehicle] = parseVehiclePositions(feed);
    expect(vehicle?.routeId).toBeNull();
    expect(vehicle?.bearing).toBeNull();
    expect(vehicle?.timestamp).toBe(NOW); // falls back to the feed's time
  });

  it('skips vehicles without a position', () => {
    const feed = decodeFeed(buildFeed(NOW, [{ id: 'e1', vehicle: { vehicle: { id: '1' } } }]));
    expect(parseVehiclePositions(feed)).toEqual([]);
  });
});

describe('parseTripUpdates', () => {
  it('maps stop predictions and treats time -1 as unknown', () => {
    const feed = decodeFeed(
      buildFeed(NOW, [
        {
          id: 'e1',
          tripUpdate: {
            trip: { tripId: 'T1', routeId: '302', scheduleRelationship: 'SCHEDULED' },
            stopTimeUpdate: [
              { stopSequence: 1, stopId: 'S1', arrival: { time: -1 }, departure: { time: NOW } },
              { stopSequence: 2, stopId: 'S2', scheduleRelationship: 'SKIPPED' },
            ],
          },
        },
      ]),
    );

    const [update] = parseTripUpdates(feed);
    expect(update?.canceled).toBe(false);
    expect(update?.routeId).toBe('302');
    expect(update?.stopTimeUpdates).toEqual([
      { stopId: 'S1', stopSequence: 1, arrivalTime: null, departureTime: NOW, skipped: false },
      { stopId: 'S2', stopSequence: 2, arrivalTime: null, departureTime: null, skipped: true },
    ]);
  });

  it('moves predictions that are dated a day too late back to the right day', () => {
    const feed = decodeFeed(
      buildFeed(NOW, [
        {
          id: 'e1',
          tripUpdate: {
            trip: { tripId: 'T1' },
            stopTimeUpdate: [
              { stopSequence: 1, arrival: { time: NOW + 86_400 + 90 } }, // a day off
              { stopSequence: 2, arrival: { time: NOW + 300 } }, // already right
            ],
          },
        },
      ]),
    );
    const times = parseTripUpdates(feed)[0]?.stopTimeUpdates.map((s) => s.arrivalTime);
    expect(times).toEqual([NOW + 90, NOW + 300]);
  });

  it('flags cancelled trips', () => {
    const feed = decodeFeed(
      buildFeed(NOW, [
        { id: 'e1', tripUpdate: { trip: { tripId: 'T9', scheduleRelationship: 'CANCELED' } } },
      ]),
    );
    expect(parseTripUpdates(feed)[0]?.canceled).toBe(true);
  });
});

describe('fixDayShift', () => {
  it('keeps times within half a day of the feed time, and leaves unknown as unknown', () => {
    expect(fixDayShift(1_000_000 - 86_400 - 60, 1_000_000)).toBe(1_000_000 - 60);
    expect(fixDayShift(1_000_000 + 2 * 3600, 1_000_000)).toBe(1_000_000 + 2 * 3600);
    expect(fixDayShift(null, 1_000_000)).toBeNull();
  });
});

describe('parseAlerts', () => {
  it('strips HTML, finds the hidden effect and uses the first line as header', () => {
    const description =
      '<div data-effect="DETOUR"></div><p><b>Route 3 detour</b>\n<p>Buses use 4 St &amp; 17 Ave.</p>';
    const feed = decodeFeed(
      buildFeed(NOW, [
        {
          id: 'A1',
          alert: {
            activePeriod: [{ start: NOW, end: NOW + 3600 }],
            informedEntity: [{ routeId: '3' }, { routeId: '3' }, { stopId: 'S1' }],
            headerText: { translation: [{ text: '', language: 'en' }] },
            descriptionText: { translation: [{ text: description, language: 'en' }] },
          },
        },
      ]),
    );

    expect(parseAlerts(feed)).toEqual([
      {
        id: 'A1',
        header: 'Route 3 detour',
        description: 'Route 3 detour\nBuses use 4 St & 17 Ave.',
        effect: 'DETOUR',
        activePeriods: [{ start: NOW, end: NOW + 3600 }],
        routeIds: ['3'],
        stopIds: ['S1'],
      },
    ]);
  });
});

describe('htmlToText', () => {
  it('turns paragraphs into lines and decodes entities', () => {
    expect(htmlToText('<p>A &amp; B</p><p>C&nbsp;D</p>')).toBe('A & B\nC D');
  });
});

describe('real Calgary Transit sample', () => {
  // A real vehiclepositions.pb captured from data.calgary.ca (see __fixtures__/README.md).
  const bytes = readFileSync(new URL('./__fixtures__/vehiclepositions.pb', import.meta.url));

  it('decodes and every vehicle is inside the Calgary area', () => {
    const vehicles = parseVehiclePositions(decodeFeed(bytes));

    expect(vehicles.length).toBeGreaterThan(100);
    for (const v of vehicles) {
      expect(v.lat).toBeGreaterThan(50.7);
      expect(v.lat).toBeLessThan(51.4);
      expect(v.lon).toBeGreaterThan(-114.5);
      expect(v.lon).toBeLessThan(-113.7);
    }
  });
});
