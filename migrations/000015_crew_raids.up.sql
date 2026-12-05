-- Crew, raids and lookouts. Every hideout houses a crew of penguins that the
-- family hires with fish and assigns to jobs: fishers, runners (district
-- good), accountants (know-how), muscle (raids and defence) and lookouts
-- (scouting). Crew output is scaled by morale, which buildings and the
-- district works raise and overcrowding lowers.
--
-- Raids let muscle steal goods (never coins) from hideouts in rival
-- districts; scouting with lookouts reveals a target first. Coins are real
-- money and never move here: raids touch hideout goods only.
ALTER TABLE hideouts
    ADD COLUMN crew_total       int NOT NULL DEFAULT 0 CHECK (crew_total >= 0),
    ADD COLUMN crew_fishers     int NOT NULL DEFAULT 0 CHECK (crew_fishers >= 0),
    ADD COLUMN crew_runners     int NOT NULL DEFAULT 0 CHECK (crew_runners >= 0),
    ADD COLUMN crew_accountants int NOT NULL DEFAULT 0 CHECK (crew_accountants >= 0),
    ADD COLUMN crew_muscle      int NOT NULL DEFAULT 0 CHECK (crew_muscle >= 0),
    ADD COLUMN crew_lookouts    int NOT NULL DEFAULT 0 CHECK (crew_lookouts >= 0),
    ADD COLUMN last_raid_at     timestamptz,
    ADD COLUMN shield_until     timestamptz,
    ADD CONSTRAINT hideouts_crew_fits CHECK (
        crew_fishers + crew_runners + crew_accountants + crew_muscle + crew_lookouts <= crew_total);

-- One row per raid, kept for both sides' reports.
CREATE TABLE raids (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    attacker_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    attacker_hideout  uuid NOT NULL REFERENCES hideouts(id) ON DELETE CASCADE,
    defender_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    defender_hideout  uuid NOT NULL REFERENCES hideouts(id) ON DELETE CASCADE,
    attack_power      int NOT NULL,
    defense_power     int NOT NULL,
    won               boolean NOT NULL,
    loot              jsonb NOT NULL DEFAULT '{}',
    attacker_lost     int NOT NULL DEFAULT 0,
    defender_lost     int NOT NULL DEFAULT 0,
    created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX raids_attacker_idx ON raids (attacker_id, created_at DESC);
CREATE INDEX raids_defender_idx ON raids (defender_id, created_at DESC);

-- Scouting reports: a snapshot of the target as the lookout saw it.
CREATE TABLE scout_reports (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_hideout   uuid NOT NULL REFERENCES hideouts(id) ON DELETE CASCADE,
    success          boolean NOT NULL,
    report           jsonb NOT NULL DEFAULT '{}',
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX scout_reports_user_idx ON scout_reports (user_id, created_at DESC);
