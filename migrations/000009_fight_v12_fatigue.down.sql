ALTER TABLE fight_events
    DROP CONSTRAINT IF EXISTS fight_events_type_check;

-- Keep already-recorded v1.2 replays readable during rollback while
-- restoring the v1.1 rule for newly inserted events.
ALTER TABLE fight_events
    ADD CONSTRAINT fight_events_type_check CHECK (type IN (
        'ROUND',
        'QUICK_ATTACK', 'HEAVY_ATTACK', 'ATTACK',
        'BLOCK', 'DEFEND', 'DODGE', 'COUNTER', 'SPECIAL',
        'EFFECT', 'FREEZE', 'BLEED', 'SHIELD', 'RAGE', 'STUN',
        'DAMAGE', 'HEAL', 'END'
    )) NOT VALID;
