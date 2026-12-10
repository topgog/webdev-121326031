-- Slice 6: sign-in with an outside provider (Google). An identity says "this person at this provider is that user".
-- The provider's own id (subject) is what is trusted afterwards, not the email, which can change.
-- Never edit this file after it has run anywhere: add 004_... instead.
-- (Rewritten once for PostgreSQL, when the database moved from SQLite for Exercise 4.)

CREATE TABLE identities (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  provider   TEXT NOT NULL,
  subject    TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, subject), -- one provider account belongs to one user
  UNIQUE (user_id, provider)  -- and one user has one account at each provider
);
