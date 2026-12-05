-- District works: a shared project every family in a district pays into
-- with fish (like donating to an island's resource site). Each level raises
-- the district-good production of every hideout there. Fish is an in-game
-- good, so this stays outside the money ledger.
ALTER TABLE districts
    ADD COLUMN works_level    int    NOT NULL DEFAULT 0 CHECK (works_level >= 0),
    ADD COLUMN works_progress bigint NOT NULL DEFAULT 0 CHECK (works_progress >= 0);

CREATE TABLE district_donations (
    district_id int    NOT NULL REFERENCES districts(id),
    user_id     uuid   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    fish_total  bigint NOT NULL DEFAULT 0 CHECK (fish_total >= 0),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (district_id, user_id)
);
CREATE INDEX district_donations_top_idx ON district_donations (district_id, fish_total DESC);
CREATE INDEX district_donations_user_idx ON district_donations (user_id);
