DROP TABLE IF EXISTS mentor_progress;
DROP TABLE IF EXISTS godfather_favors;
DROP INDEX IF EXISTS hideouts_user_selected_idx;
DROP INDEX IF EXISTS hideouts_user_district_idx;
DROP INDEX IF EXISTS hideouts_home_idx;
DELETE FROM hideouts WHERE NOT is_home;
ALTER TABLE hideouts DROP COLUMN IF EXISTS selected_at, DROP COLUMN IF EXISTS is_home;
CREATE UNIQUE INDEX hideouts_one_per_user_idx ON hideouts(user_id);
