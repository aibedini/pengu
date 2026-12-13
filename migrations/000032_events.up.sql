-- Timed events («رویداد»), scheduled from the admin console (audited).
-- An event multiplies fish from one activity and scores points; at the end
-- players over the goal get a cosmetic and the best get extra fish. Never
-- coins, never fight power.
CREATE TABLE game_events (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind         text NOT NULL CHECK (kind IN ('street_fish', 'job_fish', 'heist_loot', 'bounty_hunt')),
    title        text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 80),
    multiplier   int  NOT NULL DEFAULT 200 CHECK (multiplier BETWEEN 100 AND 300),
    goal         int  NOT NULL DEFAULT 30 CHECK (goal BETWEEN 1 AND 10000),
    starts_at    timestamptz NOT NULL,
    ends_at      timestamptz NOT NULL,
    created_by   uuid,
    created_at   timestamptz NOT NULL DEFAULT now(),
    cancelled_at timestamptz,
    CHECK (ends_at > starts_at)
);
CREATE INDEX game_events_time_idx ON game_events (ends_at, starts_at);

CREATE TABLE event_scores (
    event_id   uuid NOT NULL REFERENCES game_events(id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    points     int  NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now(),
    claimed_at timestamptz,
    PRIMARY KEY (event_id, user_id)
);
CREATE INDEX event_scores_rank_idx ON event_scores (event_id, points DESC, updated_at);
