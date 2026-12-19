-- Spy missions: what kind of trip a scouting report was, and sabotage.
ALTER TABLE scout_reports ADD COLUMN mission text NOT NULL DEFAULT 'scout'
    CHECK (mission IN ('scout', 'deep', 'sabotage'));
ALTER TABLE hideouts ADD COLUMN sabotaged_until timestamptz;
