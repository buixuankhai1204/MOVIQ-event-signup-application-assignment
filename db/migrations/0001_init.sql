-- Creates events and attendees. Plain CREATE INDEX is used because the data set is small.
-- up
CREATE TABLE events (
  id             uuid PRIMARY KEY,
  title          text NOT NULL,
  starts_at      timestamptz NOT NULL,
  capacity       integer NOT NULL CHECK (capacity BETWEEN 1 AND 100000),
  waitlist_count integer NOT NULL DEFAULT 0 CHECK (waitlist_count >= 0),
  title_tsv      tsvector GENERATED ALWAYS AS (to_tsvector('simple', title)) STORED,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_title_tsv_idx ON events USING GIN (title_tsv);
CREATE INDEX events_starts_at_id_idx ON events (starts_at, id);

CREATE TABLE attendees (
  id         uuid PRIMARY KEY,
  event_id   uuid NOT NULL REFERENCES events (id),
  name       text NOT NULL,
  email      text NOT NULL,
  status     text NOT NULL CHECK (status IN ('confirmed', 'waitlisted', 'cancelled')),
  seq        bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX attendees_event_email_key ON attendees (event_id, lower(email));
CREATE INDEX attendees_event_status_seq_idx ON attendees (event_id, status, seq);

-- down
-- Drops all event and attendee data; it cannot be reversed without data loss.
DROP TABLE attendees;
DROP TABLE events;
