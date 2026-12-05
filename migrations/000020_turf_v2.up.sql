-- Turf war v2: each district's five best-rated fighters form the front
-- line (paired with other front lines first, results count double); the
-- pot is shared by weight (win 1.0, draw 0.6, loss 0.3); revenge
-- rematches.
ALTER TABLE turf_members ADD COLUMN front_line boolean NOT NULL DEFAULT false;

CREATE TABLE rivalries (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    challenger_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    fight_id      uuid NOT NULL UNIQUE REFERENCES fights(id) ON DELETE CASCADE,
    status        text NOT NULL DEFAULT 'PENDING'
                  CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'USED', 'EXPIRED')),
    night         date, -- the night the rematch was paired
    created_at    timestamptz NOT NULL DEFAULT now(),
    CHECK (challenger_id <> target_id)
);
CREATE INDEX rivalries_target_idx ON rivalries(target_id, status);
CREATE INDEX rivalries_challenger_idx ON rivalries(challenger_id, status);
