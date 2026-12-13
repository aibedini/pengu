-- Crime jobs («کار خلاف») with energy and story chapters, plus heat,
-- police and bail. None of it touches coins or night fights.
CREATE TABLE player_crime (
    user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    energy     int  NOT NULL DEFAULT 10,
    energy_at  timestamptz NOT NULL DEFAULT now(),
    heat       int  NOT NULL DEFAULT 0 CHECK (heat >= 0 AND heat <= 100),
    heat_at    timestamptz NOT NULL DEFAULT now(),
    jail_until timestamptz,
    jail_count int  NOT NULL DEFAULT 0
);

-- Successful runs of each job (5 = mastered).
CREATE TABLE player_jobs (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    job     text NOT NULL,
    wins    int  NOT NULL DEFAULT 0,
    tries   int  NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, job)
);

-- Story chapters finished (all jobs mastered); the reward is paid once.
CREATE TABLE player_chapters (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    chapter int  NOT NULL,
    done_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, chapter)
);

-- Bail paid, by whom, for the record.
CREATE TABLE bails (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    payer_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    fish       int  NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
