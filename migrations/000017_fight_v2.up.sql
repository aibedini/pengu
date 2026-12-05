-- Fight engine v2.
--
-- Every fighter spends the same 40-point budget on four stats and picks a
-- three-card plan, a finisher trigger and perks (slots unlock by level).
-- Coin-bought items no longer change a fight; they are cosmetic.
CREATE TABLE fight_builds (
    user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    power      smallint NOT NULL CHECK (power BETWEEN 4 AND 18),
    guard      smallint NOT NULL CHECK (guard BETWEEN 4 AND 18),
    speed      smallint NOT NULL CHECK (speed BETWEEN 4 AND 18),
    tactics    smallint NOT NULL CHECK (tactics BETWEEN 4 AND 18),
    plan       text[] NOT NULL CHECK (cardinality(plan) = 3),
    finisher   text NOT NULL,
    perks      text[] NOT NULL DEFAULT '{}',
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (power + guard + speed + tactics = 40)
);

-- Commit-reveal: the night's secret is created at lock time and only its
-- hash is shown until the night has run. Seed = hash(secret, fight, users),
-- so nobody (players or staff) can steer a seed after builds are locked.
CREATE TABLE night_secrets (
    night       date PRIMARY KEY,
    secret      text NOT NULL,
    secret_hash text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    revealed_at timestamptz
);

-- The exact builds a fight was simulated with, so anyone can re-run it.
ALTER TABLE fights ADD COLUMN inputs jsonb;

-- v2 replay event types (old v1.x types stay valid for stored replays).
ALTER TABLE fight_events DROP CONSTRAINT IF EXISTS fight_events_type_check;
ALTER TABLE fight_events
    ADD CONSTRAINT fight_events_type_check CHECK (type IN (
        'ROUND', 'CARD', 'EDGE', 'FINISHER', 'PARRY', 'PERK', 'JUDGES',
        'QUICK_ATTACK', 'HEAVY_ATTACK', 'ATTACK',
        'BLOCK', 'DEFEND', 'DODGE', 'COUNTER', 'SPECIAL',
        'EFFECT', 'FREEZE', 'BLEED', 'SHIELD', 'RAGE', 'STUN',
        'DAMAGE', 'HEAL', 'END'
    ));
