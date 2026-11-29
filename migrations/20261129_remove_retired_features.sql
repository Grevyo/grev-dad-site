-- Removes everything left over from the original grev.dad that the current site and Grev Home
-- no longer use: dashboards, news, guestbooks, reactions, visits, feedback reports, access
-- requests, onboarding and interests, groups and policies, the old profile customiser, the old
-- per-field privacy levels, site settings, the XP ledger and the change-revision counter.
--
-- Nothing still in use loses data:
-- * Privacy choices that still mean something carry over to the profile card options shared
--   with Grev Home: anyone who hid their username or status keeps it hidden.
-- * Direct-message rooms, members and messages are rebuilt without the old group link (the
--   global and group chat rooms belonged to the retired chat and are left out).
-- * XP keeps counting; the triggers simply stop writing to the unused ledger.
-- * Profile headline, bio, photo, banner and tiles are untouched.
PRAGMA defer_foreign_keys = on;

-- 1. Carry hidden username and status over to the shared card options.
INSERT INTO grev_home_public_cards(user_id,card_json,updated_at)
SELECT user_id,'{}',unixepoch() FROM (
  SELECT user_id FROM user_profiles WHERE show_username=0 OR show_status=0
  UNION SELECT user_id FROM user_profile_field_privacy WHERE field_key IN ('username','status') AND visibility<>'all'
) WHERE user_id IN (SELECT id FROM users)
ON CONFLICT(user_id) DO NOTHING;

UPDATE grev_home_public_cards
SET card_json=json_set(CASE WHEN json_valid(card_json) THEN card_json ELSE '{}' END,'$.showUsername',json('false')),updated_at=unixepoch()
WHERE user_id IN (
  SELECT user_id FROM user_profiles WHERE show_username=0
  UNION SELECT user_id FROM user_profile_field_privacy WHERE field_key='username' AND visibility<>'all');

UPDATE grev_home_public_cards
SET card_json=json_set(CASE WHEN json_valid(card_json) THEN card_json ELSE '{}' END,'$.showStatus',json('false')),updated_at=unixepoch()
WHERE user_id IN (
  SELECT user_id FROM user_profiles WHERE show_status=0
  UNION SELECT user_id FROM user_profile_field_privacy WHERE field_key='status' AND visibility<>'all');

DROP TABLE IF EXISTS user_profile_field_privacy;

-- 2. user_profiles keeps only headline and bio (photo and banner live in user_profile_media).
CREATE TABLE user_profiles_next (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  headline TEXT,
  bio TEXT,
  updated_at INTEGER NOT NULL
);
INSERT INTO user_profiles_next(user_id,headline,bio,updated_at) SELECT user_id,headline,bio,updated_at FROM user_profiles;
-- Photos and banners saved by the original site before user_profile_media existed.
INSERT OR IGNORE INTO user_profile_media(user_id,media_slot,media_data,updated_at)
  SELECT user_id,'avatar',avatar_media,updated_at FROM user_profiles WHERE avatar_media IS NOT NULL AND avatar_media<>'';
INSERT OR IGNORE INTO user_profile_media(user_id,media_slot,media_data,updated_at)
  SELECT user_id,'cover',cover_media,updated_at FROM user_profiles WHERE cover_media IS NOT NULL AND cover_media<>'';
DROP TABLE user_profiles;
ALTER TABLE user_profiles_next RENAME TO user_profiles;

-- 3. Direct messages without the retired group link. Children are rebuilt first so dropping the
-- old rooms table never cascades into kept messages.
CREATE TABLE chat_rooms_next (
  id TEXT PRIMARY KEY,
  room_type TEXT NOT NULL DEFAULT 'direct' CHECK (room_type='direct'),
  title TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE chat_members_next (
  room_id TEXT NOT NULL REFERENCES chat_rooms_next(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_role TEXT NOT NULL DEFAULT 'member' CHECK (member_role IN ('member','moderator','owner')),
  joined_at INTEGER NOT NULL,
  last_read_at INTEGER,
  muted_at INTEGER,
  PRIMARY KEY(room_id,user_id)
);
CREATE TABLE chat_messages_next (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES chat_rooms_next(id) ON DELETE CASCADE,
  sender_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_type TEXT NOT NULL DEFAULT 'text' CHECK (message_type IN ('text','gif','system')),
  body TEXT NOT NULL DEFAULT '',
  media_url TEXT,
  reply_to_id TEXT REFERENCES chat_messages_next(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  edited_at INTEGER,
  deleted_at INTEGER
);
INSERT INTO chat_rooms_next(id,room_type,title,created_by,created_at,updated_at)
  SELECT id,room_type,title,created_by,created_at,updated_at FROM chat_rooms WHERE room_type='direct';
INSERT INTO chat_members_next SELECT m.room_id,m.user_id,m.member_role,m.joined_at,m.last_read_at,m.muted_at
  FROM chat_members m WHERE m.room_id IN (SELECT id FROM chat_rooms_next);
INSERT INTO chat_messages_next SELECT m.id,m.room_id,m.sender_user_id,m.message_type,m.body,m.media_url,
  CASE WHEN m.reply_to_id IN (SELECT id FROM chat_messages c WHERE c.room_id IN (SELECT id FROM chat_rooms_next)) THEN m.reply_to_id END,
  m.created_at,m.edited_at,m.deleted_at
  FROM chat_messages m WHERE m.room_id IN (SELECT id FROM chat_rooms_next);
DROP TABLE chat_messages;
DROP TABLE chat_members;
DROP TABLE chat_rooms;
ALTER TABLE chat_rooms_next RENAME TO chat_rooms;
ALTER TABLE chat_members_next RENAME TO chat_members;
ALTER TABLE chat_messages_next RENAME TO chat_messages;
CREATE INDEX chat_members_user ON chat_members(user_id,room_id);
CREATE INDEX chat_messages_room_created ON chat_messages(room_id,created_at DESC);

-- 4. Achievements from retired features (dashboards, tasks, the old chat and profile builder).
-- Earned XP stays; only the badges for features that no longer exist go.
DELETE FROM user_achievements WHERE achievement_id IN (SELECT id FROM achievement_definitions WHERE category<>'Grev Home');
DELETE FROM achievement_definitions WHERE category<>'Grev Home';

-- 5. Triggers that wrote to retired tables.
DROP TRIGGER IF EXISTS grev_home_account_progression_first_credit;
DROP TRIGGER IF EXISTS grev_home_account_progression_increment_credit;
DROP TRIGGER IF EXISTS grev_home_platform_change_activity_insert;
DROP TRIGGER IF EXISTS grev_home_platform_change_friend_request_insert;
DROP TRIGGER IF EXISTS grev_home_platform_change_friend_request_update;
DROP TRIGGER IF EXISTS grev_home_platform_change_friendship_delete;
DROP TRIGGER IF EXISTS grev_home_platform_change_friendship_insert;
DROP TRIGGER IF EXISTS grev_home_platform_change_history_insert;
DROP TRIGGER IF EXISTS grev_home_platform_change_progress_insert;
DROP TRIGGER IF EXISTS grev_home_platform_change_progress_update;
DROP TRIGGER IF EXISTS grev_news_default_subscription_after_user_insert;
DROP TRIGGER IF EXISTS platform_change_blocks_delete;
DROP TRIGGER IF EXISTS platform_change_blocks_insert;
DROP TRIGGER IF EXISTS platform_change_blocks_update;
DROP TRIGGER IF EXISTS platform_change_chat_delete;
DROP TRIGGER IF EXISTS platform_change_chat_insert;
DROP TRIGGER IF EXISTS platform_change_chat_update;
DROP TRIGGER IF EXISTS platform_change_content_items_delete;
DROP TRIGGER IF EXISTS platform_change_content_items_insert;
DROP TRIGGER IF EXISTS platform_change_content_items_update;
DROP TRIGGER IF EXISTS platform_change_guestbook_delete;
DROP TRIGGER IF EXISTS platform_change_guestbook_insert;
DROP TRIGGER IF EXISTS platform_change_guestbook_update;
DROP TRIGGER IF EXISTS platform_change_layouts_delete;
DROP TRIGGER IF EXISTS platform_change_layouts_insert;
DROP TRIGGER IF EXISTS platform_change_layouts_update;
DROP TRIGGER IF EXISTS platform_change_notifications_delete;
DROP TRIGGER IF EXISTS platform_change_notifications_insert;
DROP TRIGGER IF EXISTS platform_change_notifications_update;
DROP TRIGGER IF EXISTS platform_change_pages_delete;
DROP TRIGGER IF EXISTS platform_change_pages_insert;
DROP TRIGGER IF EXISTS platform_change_pages_update;
DROP TRIGGER IF EXISTS platform_change_presence_delete;
DROP TRIGGER IF EXISTS platform_change_presence_insert;
DROP TRIGGER IF EXISTS platform_change_presence_update;
DROP TRIGGER IF EXISTS platform_change_reactions_delete;
DROP TRIGGER IF EXISTS platform_change_reactions_insert;
DROP TRIGGER IF EXISTS platform_change_reactions_update;
DROP TRIGGER IF EXISTS platform_change_reports_delete;
DROP TRIGGER IF EXISTS platform_change_reports_insert;
DROP TRIGGER IF EXISTS platform_change_reports_update;
DROP TRIGGER IF EXISTS platform_change_subscriptions_delete;
DROP TRIGGER IF EXISTS platform_change_subscriptions_insert;
DROP TRIGGER IF EXISTS platform_change_subscriptions_update;
DROP TRIGGER IF EXISTS platform_change_visits_delete;
DROP TRIGGER IF EXISTS platform_change_visits_insert;
DROP TRIGGER IF EXISTS platform_change_visits_update;

-- Grev Home's shared XP, without the unused ledger.
CREATE TRIGGER grev_home_account_progression_first_credit AFTER INSERT ON grev_home_account_progression
WHEN NEW.home_total_xp > 0 BEGIN
  INSERT INTO user_progression(user_id,total_xp,level,updated_at) VALUES(NEW.user_id,0,1,unixepoch()) ON CONFLICT(user_id) DO NOTHING;
  UPDATE user_progression SET total_xp=total_xp+NEW.home_total_xp,level=CAST((total_xp+NEW.home_total_xp)/500 AS INTEGER)+1,updated_at=unixepoch() WHERE user_id=NEW.user_id;
END;

CREATE TRIGGER grev_home_account_progression_increment_credit AFTER UPDATE OF home_total_xp ON grev_home_account_progression
WHEN NEW.home_total_xp <> OLD.home_total_xp BEGIN
  UPDATE user_progression
  SET total_xp=MAX(0,total_xp+(NEW.home_total_xp-OLD.home_total_xp)),
      level=CAST(MAX(0,total_xp+(NEW.home_total_xp-OLD.home_total_xp))/500 AS INTEGER)+1,
      updated_at=unixepoch()
  WHERE user_id=NEW.user_id;
END;

-- 6. Retired tables (children before parents).
DROP TABLE IF EXISTS access_requests;
DROP TABLE IF EXISTS content_items;
DROP TABLE IF EXISTS dashboard_default_layouts;
DROP TABLE IF EXISTS dashboard_device_layouts;
DROP TABLE IF EXISTS dashboard_feature_group_grants;
DROP TABLE IF EXISTS dashboard_layout_drafts;
DROP TABLE IF EXISTS dashboard_layout_versions;
DROP TABLE IF EXISTS dashboard_page_collaborators;
DROP TABLE IF EXISTS feedback_report_events;
DROP TABLE IF EXISTS grev_news_dashboard_preferences;
DROP TABLE IF EXISTS grev_news_import_runs;
DROP TABLE IF EXISTS grev_news_posts;
DROP TABLE IF EXISTS grev_news_subscriptions;
DROP TABLE IF EXISTS group_memberships;
DROP TABLE IF EXISTS intention_group_grants;
DROP TABLE IF EXISTS notification_preferences;
DROP TABLE IF EXISTS platform_change_revision;
DROP TABLE IF EXISTS policy_assignments;
DROP TABLE IF EXISTS policy_rules;
DROP TABLE IF EXISTS private_group_categories;
DROP TABLE IF EXISTS profile_guestbook_reports;
DROP TABLE IF EXISTS profile_reactions;
DROP TABLE IF EXISTS profile_subscriptions;
DROP TABLE IF EXISTS profile_visits;
DROP TABLE IF EXISTS relationship_group_grants;
DROP TABLE IF EXISTS role_permissions;
DROP TABLE IF EXISTS site_settings;
DROP TABLE IF EXISTS user_dashboard_page_state;
DROP TABLE IF EXISTS user_dashboard_preferences;
DROP TABLE IF EXISTS user_dashboard_tiles;
DROP TABLE IF EXISTS user_intentions;
DROP TABLE IF EXISTS user_onboarding;
DROP TABLE IF EXISTS user_profile_card_tile_media;
DROP TABLE IF EXISTS user_profile_design;
DROP TABLE IF EXISTS user_profile_design_media;
DROP TABLE IF EXISTS user_profile_interaction_settings;
DROP TABLE IF EXISTS user_profile_preferences;
DROP TABLE IF EXISTS user_profile_tile_privacy;
DROP TABLE IF EXISTS user_relationships;
DROP TABLE IF EXISTS xp_ledger;
DROP TABLE IF EXISTS access_areas;
DROP TABLE IF EXISTS dashboard_pages;
DROP TABLE IF EXISTS feedback_reports;
DROP TABLE IF EXISTS grev_news_sources;
DROP TABLE IF EXISTS intention_options;
DROP TABLE IF EXISTS permissions;
DROP TABLE IF EXISTS policies;
DROP TABLE IF EXISTS profile_guestbook_entries;
DROP TABLE IF EXISTS relationship_options;
DROP TABLE IF EXISTS user_profile_card_tiles;
DROP TABLE IF EXISTS dashboard_features;
DROP TABLE IF EXISTS groups;
