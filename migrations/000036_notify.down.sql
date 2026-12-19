DROP TABLE IF EXISTS notify_reminders;
DROP TABLE IF EXISTS notify_bot_state;
DROP TABLE IF EXISTS notify_prefs;
DROP TABLE IF EXISTS push_subscriptions;
DROP TABLE IF EXISTS notify_link_codes;
DROP TABLE IF EXISTS notify_links;
DROP INDEX IF EXISTS notifications_push_idx;
ALTER TABLE notifications DROP COLUMN IF EXISTS pushed_at;
