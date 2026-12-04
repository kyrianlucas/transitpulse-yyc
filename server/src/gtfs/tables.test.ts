import { describe, expect, it } from 'vitest';
import { calendarSpec, routesSpec, stopsSpec, stopTimesSpec, toCopyLine } from './tables.js';

describe('row mappers', () => {
  it('maps a Calgary route row, turning empty cells into null', () => {
    expect(
      routesSpec.map({
        route_id: '3-20800',
        route_short_name: '3',
        route_long_name: 'Sandstone/Elbow Dr SW',
        route_type: '3',
        route_color: '',
        route_text_color: '',
      }),
    ).toEqual(['3-20800', '3', 'Sandstone/Elbow Dr SW', 3, null, null]);
  });

  it('trims the leading spaces Calgary puts in stop coordinates', () => {
    const row = stopsSpec.map({
      stop_id: '1700',
      stop_code: '1700',
      stop_name: 'NB Hidden Creek DR @ Beddington TR NW',
      stop_lat: '  51.154179',
      stop_lon: '-114.105482',
      location_type: '0',
    });
    expect(row?.slice(3, 5)).toEqual([51.154179, -114.105482]);
  });

  it('skips a stop with no coordinates', () => {
    expect(
      stopsSpec.map({ stop_id: 'X', stop_name: 'Nowhere', stop_lat: '', stop_lon: '' }),
    ).toBeNull();
  });

  it('stores stop times as seconds, including after midnight', () => {
    expect(
      stopTimesSpec.map({
        trip_id: 'T1',
        arrival_time: '25:10:00',
        departure_time: '25:11:00',
        stop_id: 'S1',
        stop_sequence: '4',
      }),
    ).toEqual(['T1', 4, 'S1', 90_600, 90_660]);
  });

  it('uses whichever of arrival/departure is present', () => {
    const row = stopTimesSpec.map({
      trip_id: 'T1',
      arrival_time: '',
      departure_time: '08:00:00',
      stop_id: 'S1',
      stop_sequence: '1',
    });
    expect(row?.slice(3)).toEqual([28_800, 28_800]);
  });

  it('skips untimed stops', () => {
    expect(
      stopTimesSpec.map({
        trip_id: 'T1',
        arrival_time: '',
        departure_time: '',
        stop_id: 'S1',
        stop_sequence: '2',
      }),
    ).toBeNull();
  });

  it('maps the weekly calendar to booleans and real dates', () => {
    expect(
      calendarSpec.map({
        service_id: 'WK',
        monday: '1',
        tuesday: '1',
        wednesday: '1',
        thursday: '1',
        friday: '1',
        saturday: '0',
        sunday: '0',
        start_date: '20261130',
        end_date: '20261218',
      }),
    ).toEqual(['WK', true, true, true, true, true, false, false, '2026-11-30', '2026-12-18']);
  });

  it('fails loudly on a missing required field', () => {
    expect(() => routesSpec.map({ route_short_name: '3', route_type: '3' })).toThrow(/route_id/);
  });
});

describe('toCopyLine', () => {
  it('writes tab-separated values with \\N for null and t/f for booleans', () => {
    expect(toCopyLine(['a', 1, null, true, false])).toBe('a\t1\t\\N\tt\tf\n');
  });

  it('escapes characters that would break a COPY row', () => {
    expect(toCopyLine(['tab\there', 'line\nbreak', 'back\\slash'])).toBe(
      'tab\\there\tline\\nbreak\tback\\\\slash\n',
    );
  });
});
