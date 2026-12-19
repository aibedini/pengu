-- Outside notifications: a Telegram or Bale bot chat, and browser push.
-- The worker reads new rows of `notifications`, sends the ones worth a
-- buzz to the player's linked channels and stamps pushed_at.

-- Rows written before this migration were never meant to be pushed.
ALTER TABLE notifications ADD COLUMN pushed_at timestamptz;
UPDATE notifications SET pushed_at = created_at;
CREATE INDEX notifications_push_idx ON notifications (id) WHERE pushed_at IS NULL;

CREATE TABLE notify_links (
    user_id   uuid   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel   text   NOT NULL CHECK (channel IN ('telegram', 'bale')),
    chat_id   bigint NOT NULL,
    linked_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, channel),
    UNIQUE (channel, chat_id)
);

-- One-time codes for /start <code> in the bot chat. They live 30 minutes.
CREATE TABLE notify_link_codes (
    code       text PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel    text NOT NULL CHECK (channel IN ('telegram', 'bale')),
    expires_at timestamptz NOT NULL
);

CREATE TABLE push_subscriptions (
    id         bigserial PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint   text NOT NULL UNIQUE CHECK (char_length(endpoint) <= 1000),
    p256dh     text NOT NULL CHECK (char_length(p256dh) <= 200),
    auth       text NOT NULL CHECK (char_length(auth) <= 100),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (user_id);

-- muted: nothing goes out. quiet: nothing between 23:30 and 08:00 game
-- time, except the fight-lock reminder the player asked for by fighting.
CREATE TABLE notify_prefs (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    muted   boolean NOT NULL DEFAULT false,
    quiet   boolean NOT NULL DEFAULT true
);

-- getUpdates offset per bot, so a restart does not replay old messages.
CREATE TABLE notify_bot_state (
    channel     text PRIMARY KEY,
    next_offset bigint NOT NULL DEFAULT 0
);

-- Reminders the worker makes by itself (storage full, energy full, lock
-- soon) go out at most once per kind per game day.
CREATE TABLE notify_reminders (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind    text NOT NULL,
    day     date NOT NULL,
    PRIMARY KEY (user_id, kind, day)
);
