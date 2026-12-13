-- Bounties («جایزه روی سر»): a player puts fish on a rival's head; any
-- other player who beats the rival's saved fight build in a street fight
-- takes it. Fish only, never coins. Unclaimed bounties go back after 72 h.
CREATE TABLE bounties (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    placer_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    fish        int  NOT NULL CHECK (fish > 0),
    status      text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLAIMED', 'EXPIRED')),
    hunter_id   uuid REFERENCES users(id) ON DELETE SET NULL,
    paid_fish   int  NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL,
    closed_at   timestamptz,
    CHECK (placer_id <> target_id)
);
CREATE UNIQUE INDEX bounties_one_open_idx ON bounties (placer_id, target_id) WHERE status = 'OPEN';
CREATE INDEX bounties_open_idx ON bounties (expires_at) WHERE status = 'OPEN';
CREATE INDEX bounties_placer_idx ON bounties (placer_id, created_at DESC);
CREATE INDEX bounties_hunter_idx ON bounties (hunter_id, closed_at DESC);

CREATE INDEX bounties_target_idx ON bounties (target_id) WHERE status = 'OPEN';

-- One hunt per hunter, target and game day.
CREATE TABLE bounty_hunts (
    target_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    hunter_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day        date NOT NULL,
    result     text NOT NULL,
    fish       int  NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (target_id, hunter_id, day)
);
