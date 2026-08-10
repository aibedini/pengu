-- Reverse of 000004_night.up.sql.

DROP INDEX IF EXISTS matchmaking_snapshots_night_user_key;

ALTER TABLE fights
    DROP COLUMN IF EXISTS explanation,
    DROP COLUMN IF EXISTS recommendation;

DROP TABLE IF EXISTS night_runs;

-- Suspend the append-only guard to remove any escrow entries, then restore.
DROP TRIGGER IF EXISTS ledger_entries_no_delete ON ledger_entries;
DELETE FROM ledger_entries WHERE account_id = '00000000-0000-0000-0000-000000000005';
CREATE TRIGGER ledger_entries_no_delete
    BEFORE DELETE ON ledger_entries
    FOR EACH ROW EXECUTE FUNCTION ledger_entries_append_only();

DELETE FROM ledger_accounts WHERE system_label = 'SYSTEM_ESCROW_CASH';
