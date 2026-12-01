-- Slice 2: a booking is one workstation for one block of one day.
-- bookings is also the many-to-many between users and workstations.
-- Never edit this file after it has run anywhere: add 003_... instead.

CREATE TABLE bookings (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  workstation_id INTEGER NOT NULL REFERENCES workstations (id) ON DELETE CASCADE,
  day            TEXT NOT NULL,                                  -- 'YYYY-MM-DD'
  block          INTEGER NOT NULL CHECK (block BETWEEN 1 AND 6),
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  -- The database, not an earlier SELECT, decides who gets a slot when two requests want it.
  UNIQUE (workstation_id, day, block)
);
CREATE INDEX bookings_user_day ON bookings (user_id, day);
