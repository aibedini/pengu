ALTER TABLE fight_events
    DROP CONSTRAINT IF EXISTS fight_events_type_check;

ALTER TABLE fight_events
    ADD CONSTRAINT fight_events_type_check CHECK (type IN (
        'ROUND',
        'QUICK_ATTACK', 'HEAVY_ATTACK', 'ATTACK',
        'BLOCK', 'DEFEND', 'DODGE', 'COUNTER', 'SPECIAL',
        'EFFECT', 'FREEZE', 'BLEED', 'SHIELD', 'RAGE', 'STUN', 'FATIGUE',
        'DAMAGE', 'HEAL', 'END'
    ));
