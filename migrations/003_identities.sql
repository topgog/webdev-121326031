-- Slice 6: sign-in with an outside provider (Google). An identity says "this person at this provider is that user".
-- The provider's own id (subject) is what is trusted afterwards, not the email, which can change.
-- Never edit this file after it has run anywhere: add 004_... instead.

CREATE TABLE identities (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  provider   TEXT NOT NULL,
  subject    TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (provider, subject), -- one provider account belongs to one user
  UNIQUE (user_id, provider)  -- and one user has one account at each provider
);
