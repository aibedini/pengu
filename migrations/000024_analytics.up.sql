-- Player activity for retention (one row per player per game day they used
-- the API) and the first time each player reached a funnel step.
CREATE TABLE player_days (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day     date NOT NULL,
    PRIMARY KEY (user_id, day)
);
CREATE INDEX player_days_day_idx ON player_days (day);

CREATE TABLE funnel_steps (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    step    text NOT NULL,
    at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, step)
);
CREATE INDEX funnel_steps_step_idx ON funnel_steps (step);
