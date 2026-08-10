-- PENGU seed data: starter item catalog + daily task catalog (Phase 5).
-- COMMON items are exactly the three starter items granted at signup
-- (store.CreateUserWithAdmission grants every active COMMON item).

INSERT INTO items (name, slot, rarity, asset_url, base_power, base_guard, base_speed, base_tactics, effect, price_cash, price_voucher, active) VALUES
    -- HEAD
    ('Frost Helm',            'HEAD',   'COMMON',    '/assets/equipment/head/frost-helm.svg',     2, 3, 0, 1, NULL,                                                              150,    0, true),
    ('Aurora Visor',          'HEAD',   'RARE',      NULL,                                        3, 2, 2, 2, NULL,                                                              400,  150, true),
    ('Blizzard Crown',        'HEAD',   'EPIC',      NULL,                                        6, 4, 1, 3, 'Once per fight: reflect the first COUNTER back at the attacker.', 900, 400, true),
    -- BODY
    ('Nightmail',             'BODY',   'COMMON',    '/assets/equipment/body/nightmail.svg',      1, 4, 1, 0, NULL,                                                              150,    0, true),
    ('Glacier Plate',         'BODY',   'RARE',      NULL,                                        2, 6, 0, 1, NULL,                                                              450,  180, true),
    ('Emperor''s Shroud',     'BODY',   'LEGENDARY', NULL,                                        5, 8, 2, 4, 'Immune to the first EFFECT each fight.',                           2000,  900, true),
    -- GADGET
    ('Ice Lantern',           'GADGET', 'COMMON',    '/assets/equipment/gadget/ice-lantern.svg',  1, 0, 2, 2, NULL,                                                              150,    0, true),
    ('Snowglobe of Whispers', 'GADGET', 'EPIC',      NULL,                                        0, 1, 2, 7, 'Start each fight with +1 initiative.',                             850,  450, true),
    -- TACTIC (never has a visual layer: asset_url always NULL)
    ('Slipstream Feint',      'TACTIC', 'RARE',      NULL,                                        0, 0, 4, 3, 'Your first ATTACK each fight cannot be COUNTERed.',                500,  200, true),
    ('Frozen Bulwark',        'TACTIC', 'RARE',      NULL,                                        0, 3, 0, 4, 'DEFEND also heals for a small amount.',                            500,  200, true),
    ('Peck Order',            'TACTIC', 'LEGENDARY', NULL,                                        4, 0, 4, 5, 'WIN streaks grant bonus rating.',                                 1800,  800, true)
ON CONFLICT DO NOTHING;

INSERT INTO daily_tasks (key, title, description, reward_xp, reward_voucher, reward_prep_points, target) VALUES
    ('open_intel',        'Open nightly intel',   'Read the scouting intel for tonight''s opponent.',        20,  0, 1, 1),
    ('review_replay',     'Review a replay',      'Watch the replay of your last fight.',                    15,  0, 1, 1),
    ('configure_loadout', 'Configure loadout',    'Equip or change at least one item before lock time.',     10,  5, 1, 1),
    ('training',          'Training drills',      'Complete 3 training drills.',                             30,  0, 2, 3),
    ('visit_market',      'Visit the market',     'Browse today''s market catalog.',                         10,  5, 1, 1)
ON CONFLICT (key) DO NOTHING;
