DROP TABLE IF EXISTS fight_analyses;
DROP TABLE IF EXISTS night_builds;
DROP TABLE IF EXISTS night_pairs;
ALTER TABLE night_runs DROP COLUMN IF EXISTS builds_frozen_at, DROP COLUMN IF EXISTS paired_at;
