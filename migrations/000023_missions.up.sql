-- Fight missions (daily and weekly). Progress is counted from fight data;
-- this table only records claims, one per mission per period.
CREATE TABLE mission_claims (
    user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key          text NOT NULL,
    period_start date NOT NULL,
    claimed_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, key, period_start)
);
