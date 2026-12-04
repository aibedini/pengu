-- In-game social layer and progression: private messages between players,
-- a chat channel per district (the team's room), blocks, a notification
-- feed, daily streaks, achievements, and XP-driven levels.

CREATE TABLE messages (
    id           bigserial PRIMARY KEY,
    sender_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id uuid REFERENCES users(id) ON DELETE CASCADE,
    district_id  int  REFERENCES districts(id),
    body         text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
    created_at   timestamptz NOT NULL DEFAULT now(),
    read_at      timestamptz,
    -- Exactly one destination: a player (DM) or a district room.
    CHECK ((recipient_id IS NULL) <> (district_id IS NULL))
);
CREATE INDEX messages_recipient_idx ON messages(recipient_id, id DESC) WHERE recipient_id IS NOT NULL;
CREATE INDEX messages_sender_dm_idx ON messages(sender_id, id DESC) WHERE recipient_id IS NOT NULL;
CREATE INDEX messages_unread_idx ON messages(recipient_id, sender_id) WHERE recipient_id IS NOT NULL AND read_at IS NULL;
CREATE INDEX messages_district_idx ON messages(district_id, id DESC) WHERE district_id IS NOT NULL;

CREATE TABLE user_blocks (
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, blocked_id),
    CHECK (user_id <> blocked_id)
);

CREATE TABLE notifications (
    id         bigserial PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind       text NOT NULL,
    payload    jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    read_at    timestamptz
);
CREATE INDEX notifications_user_idx ON notifications(user_id, id DESC);
CREATE INDEX notifications_unread_idx ON notifications(user_id) WHERE read_at IS NULL;

-- Daily login streak (claimed once per game day).
CREATE TABLE player_streaks (
    user_id  uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    current  int  NOT NULL DEFAULT 0 CHECK (current >= 0),
    best     int  NOT NULL DEFAULT 0 CHECK (best >= 0),
    last_day date
);

-- Unlocked achievements; the catalog lives in internal/progress.
CREATE TABLE player_achievements (
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key         text NOT NULL,
    unlocked_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, key)
);

-- Levels now follow XP: level = 1 + floor(sqrt(xp / 40)). Backfill.
UPDATE player_stats SET level = GREATEST(level, 1 + floor(sqrt(xp / 40.0))::int);
