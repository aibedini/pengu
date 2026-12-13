-- Season pass («پاس فصل»). Pass points come from playing; every 100 opens
-- a tier. The free track pays fish, goods and cosmetics. The gold track
-- costs coins (through the ledger) and pays cosmetics only, never power.
CREATE TABLE season_pass (
    user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    season           int  NOT NULL,
    premium          boolean NOT NULL DEFAULT false,
    premium_at       timestamptz,
    premium_currency text,
    claimed_free     int  NOT NULL DEFAULT 0,
    claimed_premium  int  NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, season)
);

-- Points by day, so a daily cap can apply.
CREATE TABLE season_pass_points (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    season  int  NOT NULL,
    day     date NOT NULL,
    points  int  NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, season, day)
);
