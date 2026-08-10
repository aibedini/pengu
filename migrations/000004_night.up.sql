-- PENGU night cycle (Phase 6): escrow account, night run tracking,
-- fight outcome columns.

-- Escrow system account: holds fight stakes between lock and settlement.
INSERT INTO ledger_accounts (id, user_id, currency, system_label) VALUES
    ('00000000-0000-0000-0000-000000000005', NULL, 'CASH_COINS', 'SYSTEM_ESCROW_CASH')
ON CONFLICT (id) DO NOTHING;

-- One row per fight night; drives /battle/today phase detection and makes
-- the whole night run safe to re-run.
CREATE TABLE night_runs (
    night        date PRIMARY KEY,
    locked_at    timestamptz,
    started_at   timestamptz,
    completed_at timestamptz,
    stats        jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- Settlement output: human-readable explanations stored on the fight.
ALTER TABLE fights
    ADD COLUMN explanation   jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN recommendation text;

-- One snapshot per player per night (idempotent snapshotting on re-run).
CREATE UNIQUE INDEX matchmaking_snapshots_night_user_key
    ON matchmaking_snapshots(night, user_id);
