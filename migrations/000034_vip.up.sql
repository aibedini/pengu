-- VIP («ویژه»): a monthly pass bought with coins through the ledger. It
-- gives looks (frame_vip, color_vip while active) and small conveniences
-- (cheaper build speed-ups). Never a second build queue, energy or power.
CREATE TABLE player_vip (
    user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    until      timestamptz NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now(),
    months     int NOT NULL DEFAULT 0
);

-- Paid build speed-ups, one row per purchase (the ledger holds the money).
CREATE TABLE build_speedups (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    queue_id   uuid NOT NULL REFERENCES build_queue(id) ON DELETE CASCADE,
    seconds    int NOT NULL,
    price      bigint NOT NULL,
    currency   text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX build_speedups_user_idx ON build_speedups(user_id, created_at DESC);
