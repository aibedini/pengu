-- Glicko-2 hidden rating: ratings.mmr stays the (rounded) rating; RD and
-- volatility are added. last_night widens RD for nights without a fight.
ALTER TABLE ratings
    ADD COLUMN rd         double precision NOT NULL DEFAULT 350,
    ADD COLUMN vol        double precision NOT NULL DEFAULT 0.06,
    ADD COLUMN last_night date;

-- Leagues: visible points per 28-night season. A new season starts from
-- half of the previous season's points.
CREATE TABLE season_standings (
    season     int  NOT NULL CHECK (season >= 1),
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    points     int  NOT NULL DEFAULT 0 CHECK (points >= 0),
    wins       int  NOT NULL DEFAULT 0,
    losses     int  NOT NULL DEFAULT 0,
    draws      int  NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (season, user_id)
);
CREATE INDEX season_standings_points_idx ON season_standings(season, points DESC);

-- Daily tickets for street fights and the practice sandbox (game day).
CREATE TABLE battle_daily_usage (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day     date NOT NULL,
    street  int  NOT NULL DEFAULT 0,
    sandbox int  NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, day)
);

-- Street fights: daytime fights against a "ghost" (another player's saved
-- build). No coins ever; fish and XP only.
CREATE TABLE street_fights (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ghost_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    ghost_name    text NOT NULL,
    day           date NOT NULL,
    result        text NOT NULL CHECK (result IN ('WIN', 'LOSS', 'DRAW')),
    seed          bigint NOT NULL,
    inputs        jsonb NOT NULL,
    fish          int NOT NULL DEFAULT 0,
    xp            int NOT NULL DEFAULT 0,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX street_fights_user_idx ON street_fights(user_id, created_at DESC);

-- Practice nights: a new player's first nights fight for fish and XP with
-- no stake. Practice fighters only meet each other.
CREATE TABLE night_practice (
    night   date NOT NULL,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (night, user_id)
);
