-- Reliability history (Phase 6).
--
-- The live feeds only say what is happening right now. To answer "how reliable
-- is route 3 on weekday evenings?" we have to write down what happened, every
-- day, and add it up later. Two tables do that.
--
-- Unlike the gtfs_* tables, these are never wiped by a timetable import.

-- One row per bus arriving at a stop: how late (or early) it was.
-- We keep updating the row while the bus approaches the stop; the last
-- prediction before it gets there is our best measure of when it arrived.
CREATE TABLE stop_arrivals (
  service_date      date NOT NULL,
  trip_id           text NOT NULL,
  stop_sequence     integer NOT NULL,
  stop_id           text NOT NULL,
  route_short_name  text NOT NULL,
  scheduled_at      timestamptz NOT NULL,
  -- Positive = late, negative = early.
  delay_seconds     integer NOT NULL,
  -- The feed time of the prediction we kept.
  observed_at       timestamptz NOT NULL,
  PRIMARY KEY (service_date, trip_id, stop_sequence)
);
-- Reliability pages ask "route X, last N days".
CREATE INDEX stop_arrivals_route_time_idx ON stop_arrivals (route_short_name, scheduled_at);
-- "My stop" (Phase 7) asks "stop X, last N days".
CREATE INDEX stop_arrivals_stop_time_idx ON stop_arrivals (stop_id, scheduled_at);

-- One row per scheduled bus trip the ghost check looked at, and how it went.
CREATE TABLE trip_outcomes (
  service_date      date NOT NULL,
  trip_id           text NOT NULL,
  route_short_name  text NOT NULL,
  scheduled_start   timestamptz NOT NULL,
  -- Ever flagged as a ghost (no bus for 5+ minutes) while it should have been running.
  was_ghost         boolean NOT NULL DEFAULT false,
  -- Calgary Transit cancelled it (and told riders).
  was_canceled      boolean NOT NULL DEFAULT false,
  first_checked_at  timestamptz NOT NULL,
  last_checked_at   timestamptz NOT NULL,
  PRIMARY KEY (service_date, trip_id)
);
CREATE INDEX trip_outcomes_route_time_idx ON trip_outcomes (route_short_name, scheduled_start);
