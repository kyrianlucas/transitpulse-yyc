import { parseGtfsDate, parseGtfsTime } from './time.js';

/**
 * How each GTFS file maps onto a database table.
 *
 * A GTFS feed is a zip of CSV files. Each spec says which file to read, which
 * table to fill, and how to turn one CSV row into one database row. Keeping the
 * mapping as plain functions makes them easy to unit-test.
 */

export type CsvRow = Record<string, string | undefined>;
export type DbValue = string | number | boolean | null;

export interface TableSpec {
  file: string;
  table: string;
  columns: string[];
  /** Return null to skip a row that can't be used. */
  map: (row: CsvRow) => DbValue[] | null;
}

/** Empty CSV cells become NULL in the database. */
function text(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function int(value: string | undefined): number | null {
  const t = text(value);
  if (t === null) return null;
  const n = Number(t);
  if (!Number.isInteger(n)) throw new Error(`Expected a whole number, got "${value}"`);
  return n;
}

function required(value: string | undefined, field: string): string {
  const t = text(value);
  if (t === null) throw new Error(`Missing required field "${field}"`);
  return t;
}

const bool = (value: string | undefined) => value?.trim() === '1';

export const routesSpec: TableSpec = {
  file: 'routes.txt',
  table: 'gtfs_routes',
  columns: ['route_id', 'short_name', 'long_name', 'route_type', 'color', 'text_color'],
  map: (r) => [
    required(r.route_id, 'route_id'),
    // Some feeds only fill long_name; fall back so short_name is never empty.
    text(r.route_short_name) ?? text(r.route_long_name) ?? required(r.route_id, 'route_id'),
    text(r.route_long_name),
    int(r.route_type) ?? 3,
    text(r.route_color),
    text(r.route_text_color),
  ],
};

export const stopsSpec: TableSpec = {
  file: 'stops.txt',
  table: 'gtfs_stops',
  columns: ['stop_id', 'stop_code', 'name', 'lat', 'lon', 'location_type', 'parent_station'],
  map: (r) => {
    // Careful: Number('') is 0, which would put a blank stop in the ocean off Africa.
    const latText = text(r.stop_lat);
    const lonText = text(r.stop_lon);
    const lat = Number(latText);
    const lon = Number(lonText);
    // A stop we can't place on the map is no use to us.
    if (latText === null || lonText === null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      return null;
    }
    return [
      required(r.stop_id, 'stop_id'),
      text(r.stop_code),
      text(r.stop_name) ?? '(unnamed stop)',
      lat,
      lon,
      int(r.location_type) ?? 0,
      text(r.parent_station),
    ];
  },
};

export const calendarSpec: TableSpec = {
  file: 'calendar.txt',
  table: 'gtfs_calendar',
  columns: [
    'service_id',
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'saturday',
    'sunday',
    'start_date',
    'end_date',
  ],
  map: (r) => [
    required(r.service_id, 'service_id'),
    bool(r.monday),
    bool(r.tuesday),
    bool(r.wednesday),
    bool(r.thursday),
    bool(r.friday),
    bool(r.saturday),
    bool(r.sunday),
    parseGtfsDate(required(r.start_date, 'start_date')),
    parseGtfsDate(required(r.end_date, 'end_date')),
  ],
};

export const calendarDatesSpec: TableSpec = {
  file: 'calendar_dates.txt',
  table: 'gtfs_calendar_dates',
  columns: ['service_id', 'date', 'exception_type'],
  map: (r) => [
    required(r.service_id, 'service_id'),
    parseGtfsDate(required(r.date, 'date')),
    int(r.exception_type),
  ],
};

export const tripsSpec: TableSpec = {
  file: 'trips.txt',
  table: 'gtfs_trips',
  columns: [
    'trip_id',
    'route_id',
    'service_id',
    'headsign',
    'direction_id',
    'block_id',
    'shape_id',
  ],
  map: (r) => [
    required(r.trip_id, 'trip_id'),
    required(r.route_id, 'route_id'),
    required(r.service_id, 'service_id'),
    text(r.trip_headsign),
    int(r.direction_id),
    text(r.block_id),
    text(r.shape_id),
  ],
};

export const stopTimesSpec: TableSpec = {
  file: 'stop_times.txt',
  table: 'gtfs_stop_times',
  columns: ['trip_id', 'stop_sequence', 'stop_id', 'arrival_secs', 'departure_secs'],
  map: (r) => {
    const arrival = text(r.arrival_time);
    const departure = text(r.departure_time);
    // GTFS allows untimed stops between timepoints; we only keep timed ones.
    if (!arrival && !departure) return null;
    return [
      required(r.trip_id, 'trip_id'),
      int(r.stop_sequence),
      required(r.stop_id, 'stop_id'),
      parseGtfsTime((arrival ?? departure) as string),
      parseGtfsTime((departure ?? arrival) as string),
    ];
  },
};

/** In load order. calendar.txt OR calendar_dates.txt may be missing in a valid feed. */
export const TABLE_SPECS: TableSpec[] = [
  routesSpec,
  stopsSpec,
  calendarSpec,
  calendarDatesSpec,
  tripsSpec,
  stopTimesSpec,
];

export const OPTIONAL_FILES = new Set(['calendar.txt', 'calendar_dates.txt']);

/**
 * Format one row for Postgres COPY (text format): tab-separated, \N for NULL.
 * Backslashes, tabs and newlines inside values must be escaped or they would
 * break the row apart.
 */
export function toCopyLine(values: DbValue[]): string {
  return (
    values
      .map((v) => {
        if (v === null) return '\\N';
        if (typeof v === 'boolean') return v ? 't' : 'f';
        return String(v)
          .replace(/\\/g, '\\\\')
          .replace(/\t/g, '\\t')
          .replace(/\n/g, '\\n')
          .replace(/\r/g, '\\r');
      })
      .join('\t') + '\n'
  );
}
