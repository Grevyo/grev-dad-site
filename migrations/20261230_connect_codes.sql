-- One-use codes for signing in to GCSTV with a grev.dad account. Each lasts a minute; only its hash is kept.
CREATE TABLE connect_codes (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX connect_codes_user_idx ON connect_codes(user_id);
