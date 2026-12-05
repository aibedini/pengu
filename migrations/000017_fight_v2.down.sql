ALTER TABLE fight_events DROP CONSTRAINT IF EXISTS fight_events_type_check;
-- NOT VALID keeps stored v2 replays during a rollback.
ALTER TABLE fight_events
    ADD CONSTRAINT fight_events_type_check CHECK (type IN (
        'ROUND',
        'QUICK_ATTACK', 'HEAVY_ATTACK', 'ATTACK',
        'BLOCK', 'DEFEND', 'DODGE', 'COUNTER', 'SPECIAL',
        'EFFECT', 'FREEZE', 'BLEED', 'SHIELD', 'RAGE', 'STUN',
        'DAMAGE', 'HEAL', 'END'
    )) NOT VALID;
ALTER TABLE fights DROP COLUMN IF EXISTS inputs;
DROP TABLE IF EXISTS night_secrets;
DROP TABLE IF EXISTS fight_builds;
