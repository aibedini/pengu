-- Family heists («سرقت باندی»): an officer plans one, members take roles
-- (driver, muscle, lookout), the heist runs for some hours and the loot
-- (fish and goods, never coins) is split among the crew.
CREATE TABLE family_heists (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    family_id   uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
    kind        text NOT NULL,
    status      text NOT NULL DEFAULT 'PLANNING' CHECK (status IN ('PLANNING', 'RUNNING', 'DONE', 'CANCELLED')),
    created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    started_at  timestamptz,
    ends_at     timestamptz,
    chance      int,
    success     boolean,
    loot        jsonb
);
CREATE UNIQUE INDEX family_heists_active_idx ON family_heists (family_id) WHERE status IN ('PLANNING', 'RUNNING');
CREATE INDEX family_heists_due_idx ON family_heists (ends_at) WHERE status = 'RUNNING';
CREATE INDEX family_heists_family_idx ON family_heists (family_id, created_at DESC);

CREATE TABLE family_heist_crew (
    heist_id  uuid NOT NULL REFERENCES family_heists(id) ON DELETE CASCADE,
    user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role      text NOT NULL CHECK (role IN ('DRIVER', 'MUSCLE', 'LOOKOUT')),
    power     int  NOT NULL DEFAULT 0,
    joined_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (heist_id, user_id)
);
