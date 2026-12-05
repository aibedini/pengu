-- End-of-season rewards: fish, XP and a cosmetic badge per league (never
-- coins). One row per fighter per closed season; claimed by the player.
CREATE TABLE season_closings (
    season    int PRIMARY KEY,
    closed_at timestamptz NOT NULL DEFAULT now(),
    rewards   int NOT NULL
);

CREATE TABLE season_rewards (
    season     int  NOT NULL,
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    league     text NOT NULL,
    division   int  NOT NULL,
    rank       int  NOT NULL,
    points     int  NOT NULL,
    fish       bigint NOT NULL CHECK (fish >= 0),
    xp         int  NOT NULL CHECK (xp >= 0),
    badge      text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    claimed_at timestamptz,
    PRIMARY KEY (season, user_id)
);
CREATE INDEX season_rewards_user_idx ON season_rewards(user_id, season DESC);
