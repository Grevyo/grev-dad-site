-- "Play together" invites between friends. grev.dad only introduces the two consoles: it stores who
-- invited whom, what must match on both sides, and (briefly) how to join. Games never run here.
CREATE TABLE grev_home_play_invites (
  id TEXT PRIMARY KEY,
  host_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  guest_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Which online-play system connects the consoles, so more can be added without a new table.
  system TEXT NOT NULL,
  platform TEXT NOT NULL,
  game_title TEXT NOT NULL,
  -- Fingerprints, not files: the same game and the same emulator build on both consoles.
  game_key TEXT NOT NULL,
  core TEXT NOT NULL,
  core_key TEXT NOT NULL,
  emulator_version TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','accepted','ready','declined','cancelled')),
  join_json TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  CHECK (host_user_id <> guest_user_id)
);
CREATE INDEX grev_home_play_invites_guest_idx ON grev_home_play_invites(guest_user_id,expires_at);
CREATE INDEX grev_home_play_invites_host_idx ON grev_home_play_invites(host_user_id,expires_at);
