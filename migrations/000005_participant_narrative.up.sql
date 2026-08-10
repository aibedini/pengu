-- Store fight explanations from each participant's perspective. A single
-- fight-level narrative is ambiguous when the OPPONENT opens their replay.
ALTER TABLE fight_players
    ADD COLUMN explanation jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN recommendation text;
