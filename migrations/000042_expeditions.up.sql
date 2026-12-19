-- Penguin expeditions: the player's penguin goes on a timed trip and
-- comes back with fish, goods and XP. The reward is decided at the start.
CREATE TABLE expeditions (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    dest       text NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now(),
    ends_at    timestamptz NOT NULL,
    reward     jsonb NOT NULL,
    story      int  NOT NULL DEFAULT 0,
    notified   boolean NOT NULL DEFAULT false,
    claimed_at timestamptz
);
CREATE UNIQUE INDEX expeditions_one_open_idx ON expeditions (user_id) WHERE claimed_at IS NULL;
CREATE INDEX expeditions_back_idx ON expeditions (ends_at) WHERE NOT notified;
CREATE INDEX expeditions_user_idx ON expeditions (user_id, started_at DESC);
