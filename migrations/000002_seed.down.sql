-- Remove PENGU seed data (reverse of 000002_seed.up.sql).

DELETE FROM daily_tasks WHERE key IN (
    'open_intel', 'review_replay', 'configure_loadout', 'training', 'visit_market'
);

-- inventory has ON DELETE RESTRICT on item_id; loadouts SET NULL on their own.
DELETE FROM inventory WHERE item_id IN (
    SELECT id FROM items WHERE name IN (
        'Frost Helm', 'Aurora Visor', 'Blizzard Crown',
        'Nightmail', 'Glacier Plate', 'Emperor''s Shroud',
        'Ice Lantern', 'Snowglobe of Whispers',
        'Slipstream Feint', 'Frozen Bulwark', 'Peck Order'
    )
);

DELETE FROM items WHERE name IN (
    'Frost Helm', 'Aurora Visor', 'Blizzard Crown',
    'Nightmail', 'Glacier Plate', 'Emperor''s Shroud',
    'Ice Lantern', 'Snowglobe of Whispers',
    'Slipstream Feint', 'Frozen Bulwark', 'Peck Order'
);
