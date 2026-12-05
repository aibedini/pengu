DROP TABLE IF EXISTS scout_reports;
DROP TABLE IF EXISTS raids;
ALTER TABLE hideouts
    DROP CONSTRAINT IF EXISTS hideouts_crew_fits,
    DROP COLUMN IF EXISTS shield_until,
    DROP COLUMN IF EXISTS last_raid_at,
    DROP COLUMN IF EXISTS crew_lookouts,
    DROP COLUMN IF EXISTS crew_muscle,
    DROP COLUMN IF EXISTS crew_accountants,
    DROP COLUMN IF EXISTS crew_runners,
    DROP COLUMN IF EXISTS crew_fishers,
    DROP COLUMN IF EXISTS crew_total;
