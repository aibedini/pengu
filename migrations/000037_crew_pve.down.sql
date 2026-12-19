DROP TABLE IF EXISTS boss_hits;
DROP TABLE IF EXISTS district_bosses;
DROP TABLE IF EXISTS player_gangs;
ALTER TABLE hideouts DROP COLUMN IF EXISTS crew_shooters, DROP COLUMN IF EXISTS crew_bodyguards,
    DROP COLUMN IF EXISTS crew_drivers, DROP COLUMN IF EXISTS crew_lawyers;
DELETE FROM hideout_buildings WHERE slot >= 12;
ALTER TABLE hideout_buildings DROP CONSTRAINT IF EXISTS hideout_buildings_slot_check;
ALTER TABLE hideout_buildings ADD CONSTRAINT hideout_buildings_slot_check CHECK (slot >= 0 AND slot < 12);
