-- Planning night: at PAIRING_TIME (22:00) stakes are escrowed and each
-- fighter's opponent is fixed and shown; builds stay editable until the
-- build lock (23:55), when they are frozen for the fight.
ALTER TABLE night_runs
    ADD COLUMN paired_at timestamptz,
    ADD COLUMN builds_frozen_at timestamptz;

CREATE TABLE night_pairs (
    night      date NOT NULL,
    user_a     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_b     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (night, user_a),
    UNIQUE (night, user_b),
    CHECK (user_a <> user_b)
);

-- One row per fighter and night: the build frozen at the build lock.
CREATE TABLE night_builds (
    night   date NOT NULL,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    build   jsonb NOT NULL,
    PRIMARY KEY (night, user_id)
);

-- "What if" analysis, computed once when a fighter first opens it.
CREATE TABLE fight_analyses (
    fight_id   uuid NOT NULL REFERENCES fights(id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    data       jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (fight_id, user_id)
);
