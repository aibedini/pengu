-- Daily free chest: one a game day, its reward kept for the history.
CREATE TABLE player_chests (
    user_id   uuid  NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day       date  NOT NULL,
    reward    jsonb NOT NULL,
    opened_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, day)
);

-- The raiders board counts this week's won raids.
CREATE INDEX raids_created_idx ON raids (created_at) WHERE won;
