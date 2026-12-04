-- Static GTFS schedule from Calgary Transit.
-- Every import replaces the contents of these tables in one transaction.
--
-- Times of day are stored as seconds since the start of the service day
-- (e.g. "25:10:00" -> 90600) because GTFS trips can run past midnight.
-- There are no foreign keys: real feeds are sometimes slightly inconsistent,
-- and we would rather import them than reject the whole timetable.

CREATE TABLE gtfs_routes (
  route_id    text PRIMARY KEY,
  short_name  text NOT NULL,
  long_name   text,
  route_type  smallint NOT NULL,           -- 0 = CTrain (light rail), 3 = bus
  color       text,
  text_color  text
);
CREATE INDEX gtfs_routes_short_name_idx ON gtfs_routes (short_name);

CREATE TABLE gtfs_stops (
  stop_id        text PRIMARY KEY,
  stop_code      text,
  name           text NOT NULL,
  lat            double precision NOT NULL,
  lon            double precision NOT NULL,
  location_type  smallint NOT NULL DEFAULT 0,
  parent_station text
);

CREATE TABLE gtfs_calendar (
  service_id  text PRIMARY KEY,
  monday      boolean NOT NULL,
  tuesday     boolean NOT NULL,
  wednesday   boolean NOT NULL,
  thursday    boolean NOT NULL,
  friday      boolean NOT NULL,
  saturday    boolean NOT NULL,
  sunday      boolean NOT NULL,
  start_date  date NOT NULL,
  end_date    date NOT NULL
);

-- Holidays and one-off changes. 1 = service added on this date, 2 = service removed.
CREATE TABLE gtfs_calendar_dates (
  service_id      text NOT NULL,
  date            date NOT NULL,
  exception_type  smallint NOT NULL CHECK (exception_type IN (1, 2)),
  PRIMARY KEY (service_id, date)
);

CREATE TABLE gtfs_trips (
  trip_id       text PRIMARY KEY,
  route_id      text NOT NULL,
  service_id    text NOT NULL,
  headsign      text,
  direction_id  smallint,
  block_id      text,
  shape_id      text
);
CREATE INDEX gtfs_trips_route_id_idx ON gtfs_trips (route_id);
CREATE INDEX gtfs_trips_service_id_idx ON gtfs_trips (service_id);

CREATE TABLE gtfs_stop_times (
  trip_id         text NOT NULL,
  stop_sequence   integer NOT NULL,
  stop_id         text NOT NULL,
  arrival_secs    integer NOT NULL,
  departure_secs  integer NOT NULL,
  PRIMARY KEY (trip_id, stop_sequence)
);
-- For "next arrivals at my stop" (Phase 7).
CREATE INDEX gtfs_stop_times_stop_idx ON gtfs_stop_times (stop_id, departure_secs);

-- Derived after each import: when each trip starts and ends.
-- Ghost detection (Phase 5) asks "which trips should be running right now?"
-- many times a minute; answering from this small table is much faster than
-- scanning 2.5 million stop times each time.
CREATE TABLE gtfs_trip_spans (
  trip_id     text PRIMARY KEY,
  start_secs  integer NOT NULL,
  end_secs    integer NOT NULL,
  stop_count  integer NOT NULL
);
CREATE INDEX gtfs_trip_spans_time_idx ON gtfs_trip_spans (start_secs, end_secs);

-- One row per import, so we know which timetable is loaded and when.
CREATE TABLE gtfs_imports (
  id               serial PRIMARY KEY,
  imported_at      timestamptz NOT NULL DEFAULT now(),
  source           text NOT NULL,
  feed_start_date  date,
  feed_end_date    date,
  row_counts       jsonb NOT NULL,
  duration_ms      integer NOT NULL
);
