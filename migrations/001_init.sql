-- Slice 1: accounts, sessions, labs and their workstations.
-- Never edit this file after it has run anywhere: add 004_... instead.
-- (Rewritten once for PostgreSQL, when the database moved from SQLite for Exercise 4.)

CREATE TABLE users (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('student', 'staff')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The browser holds a random token; only its SHA-256 is stored, so a leaked
-- database cannot be used to sign in.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at BIGINT NOT NULL, -- milliseconds since the epoch
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_id ON sessions (user_id);

CREATE TABLE labs (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE workstations (
  id     INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lab_id INTEGER NOT NULL REFERENCES labs (id) ON DELETE CASCADE,
  name   TEXT NOT NULL,
  UNIQUE (lab_id, name)
);
CREATE INDEX workstations_lab_id ON workstations (lab_id);
