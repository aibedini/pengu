-- Family roles: recruiters answer join requests, diplomats handle pacts.
ALTER TABLE family_members DROP CONSTRAINT IF EXISTS family_members_role_check;
ALTER TABLE family_members ADD CONSTRAINT family_members_role_check
    CHECK (role IN ('BOSS', 'UNDERBOSS', 'RECRUITER', 'DIPLOMAT', 'MEMBER'));

-- Pacts: two families that promise not to rob each other.
CREATE TABLE family_pacts (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    from_family uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
    to_family   uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
    status      text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACTIVE')),
    created_at  timestamptz NOT NULL DEFAULT now(),
    accepted_at timestamptz,
    CHECK (from_family <> to_family)
);
CREATE UNIQUE INDEX family_pacts_pair_idx ON family_pacts (LEAST(from_family, to_family), GREATEST(from_family, to_family));
CREATE INDEX family_pacts_to_idx ON family_pacts (to_family);

-- Blocks: every district has 6 blocks; each week the best families of
-- last week hold them and their members collect a little fish a day.
CREATE TABLE district_blocks (
    district_id int      NOT NULL REFERENCES districts(id),
    week        date     NOT NULL,
    block       smallint NOT NULL CHECK (block BETWEEN 1 AND 6),
    family_id   uuid     REFERENCES families(id) ON DELETE SET NULL,
    PRIMARY KEY (district_id, week, block)
);

CREATE TABLE family_block_claims (
    user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day       date NOT NULL,
    family_id uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
    fish      int  NOT NULL,
    PRIMARY KEY (user_id, day)
);
