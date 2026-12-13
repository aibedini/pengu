-- First-time tutorial fight against the mentor. Rewarded once, on the
-- first win; tries are counted for the funnel.
CREATE TABLE player_tutorial (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    tries   int NOT NULL DEFAULT 0,
    done_at timestamptz
);
