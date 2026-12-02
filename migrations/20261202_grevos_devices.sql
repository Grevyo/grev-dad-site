-- GrevOS screens (Grev Home smart displays) linked to grev.dad accounts.
-- A household can have several screens, so unlike Grevstation (one console per account) each screen is
-- its own device row. Linking is a device-code flow: the screen shows a code, a signed-in member
-- approves it on grev.dad, and the screen receives a device token (stored here only as a SHA-256 hash).
PRAGMA foreign_keys = ON;

CREATE TABLE grevos_link_requests (
  id TEXT PRIMARY KEY,
  device_code_hash TEXT NOT NULL UNIQUE,
  user_code TEXT NOT NULL COLLATE NOCASE UNIQUE,
  device_name TEXT NOT NULL DEFAULT '',
  household TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  approved_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  approved_at INTEGER,
  denied_at INTEGER,
  device_id TEXT,
  token_issued_at INTEGER,
  CHECK (expires_at > created_at)
);
CREATE INDEX grevos_link_requests_expiry_idx ON grevos_link_requests(expires_at);

CREATE TABLE grevos_devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  household TEXT NOT NULL DEFAULT '',
  token_hash TEXT UNIQUE,
  version TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER,
  revoked_at INTEGER
);
CREATE INDEX grevos_devices_user_idx ON grevos_devices(user_id) WHERE revoked_at IS NULL;

-- Things sent from grev.dad to a screen (for now: YouTube videos for the YouTube Kitchen).
-- The screen collects them and confirms each one, so nothing is lost if it is offline.
CREATE TABLE grevos_inbox (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES grevos_devices(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  sent_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  delivered_at INTEGER
);
CREATE INDEX grevos_inbox_pending_idx ON grevos_inbox(device_id, delivered_at);
