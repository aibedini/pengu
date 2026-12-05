-- Expansion, godfather favours and the mentor.
--
-- A family may run a second hideout in another district. The first hideout
-- is the home: its district is the family's turf-war team and chat room.
-- The player works in one hideout at a time (the most recently selected).
DROP INDEX IF EXISTS hideouts_one_per_user_idx;
ALTER TABLE hideouts
    ADD COLUMN is_home     boolean NOT NULL DEFAULT true,
    ADD COLUMN selected_at timestamptz NOT NULL DEFAULT now();
CREATE UNIQUE INDEX hideouts_home_idx ON hideouts(user_id) WHERE is_home;
CREATE UNIQUE INDEX hideouts_user_district_idx ON hideouts(user_id, district_id);
CREATE INDEX hideouts_user_selected_idx ON hideouts(user_id, selected_at DESC);

-- Godfather favours: fighters of the district that controls the city may
-- claim one favour per turf night. Favours give goods, crew or a raid
-- shield, never coins or fight power.
CREATE TABLE godfather_favors (
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    night      date NOT NULL,
    favor      text NOT NULL CHECK (favor IN ('tribute', 'shield', 'recruits')),
    claimed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, night)
);

-- Mentor: a chain of starter missions. step = how many are claimed.
CREATE TABLE mentor_progress (
    user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    step       int NOT NULL DEFAULT 0 CHECK (step >= 0),
    updated_at timestamptz NOT NULL DEFAULT now()
);
