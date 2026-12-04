-- Turf wars: every district is a team. Each night a family member who
-- locks in also puts a turf stake into escrow. After the fights, the
-- district with the best win rate controls the city for the day and its
-- fighters split the whole turf pot; every other district's fighters lose
-- their stake. All money moves through the ledger (see internal/night/turf.go).

-- Players may move their family to another district, with a cooldown so
-- nobody hops onto the winning side every night.
ALTER TABLE hideouts ADD COLUMN district_changed_at timestamptz;

-- Team membership frozen at lock time (the district a player fights for
-- tonight), plus the turf stake and the settled outcome.
CREATE TABLE turf_members (
    night       date NOT NULL,
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    district_id int  NOT NULL REFERENCES districts(id),
    stake       bigint NOT NULL CHECK (stake > 0),
    outcome     text CHECK (outcome IN ('WON', 'LOST', 'REFUNDED')),
    payout      bigint NOT NULL DEFAULT 0 CHECK (payout >= 0),
    PRIMARY KEY (night, user_id)
);
CREATE INDEX turf_members_user_idx ON turf_members(user_id, night DESC);

-- One row per district per night once the turf war is settled.
CREATE TABLE turf_results (
    night       date NOT NULL,
    district_id int  NOT NULL REFERENCES districts(id),
    fighters    int  NOT NULL,
    wins        int  NOT NULL,
    draws       int  NOT NULL,
    losses      int  NOT NULL,
    score_milli int  NOT NULL, -- (wins + draws/2) / fighters × 1000
    rank        int  NOT NULL,
    won         boolean NOT NULL,
    pot         bigint NOT NULL,
    payout_each bigint NOT NULL,
    settled_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (night, district_id)
);
CREATE INDEX turf_results_won_idx ON turf_results(district_id) WHERE won;
