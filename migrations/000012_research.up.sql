-- Know-how and the research tree. Know-how is an in-game point earned by a
-- hideout's counting room; like goods it is never withdrawable and never
-- convertible to Cash, so it stays outside the money ledger. It has no cap.
ALTER TABLE hideouts ADD COLUMN knowhow_milli bigint NOT NULL DEFAULT 0 CHECK (knowhow_milli >= 0);

CREATE TABLE hideout_research (
    hideout_id    uuid NOT NULL REFERENCES hideouts(id) ON DELETE CASCADE,
    tech          text NOT NULL,
    researched_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (hideout_id, tech)
);
