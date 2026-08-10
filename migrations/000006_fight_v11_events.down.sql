ALTER TABLE fight_events
    DROP CONSTRAINT IF EXISTS fight_events_type_check;

-- NOT VALID preserves already-recorded v1.1 replays during a rollback while
-- restoring the v1.0 rule for newly inserted events.
ALTER TABLE fight_events
    ADD CONSTRAINT fight_events_type_check CHECK (type IN (
        'ATTACK', 'DEFEND', 'COUNTER', 'EFFECT', 'DAMAGE', 'HEAL', 'END'
    )) NOT VALID;
