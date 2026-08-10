-- Reverse of 000003_referrals.up.sql.

ALTER TABLE daily_task_progress DROP COLUMN IF EXISTS prep_points_earned;

-- ledger_entries is append-only; suspend the guard for this administrative
-- rollback, then restore it.
DROP TRIGGER IF EXISTS ledger_entries_no_delete ON ledger_entries;
DELETE FROM ledger_entries WHERE account_id IN (
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000004'
);
CREATE TRIGGER ledger_entries_no_delete
    BEFORE DELETE ON ledger_entries
    FOR EACH ROW EXECUTE FUNCTION ledger_entries_append_only();
DELETE FROM ledger_accounts WHERE system_label IN (
    'SYSTEM_SOURCE_CASH', 'SYSTEM_SOURCE_VOUCHER', 'SYSTEM_SINK_CASH', 'SYSTEM_SINK_VOUCHER'
);
DROP INDEX IF EXISTS ledger_accounts_system_label_key;
ALTER TABLE ledger_accounts DROP COLUMN IF EXISTS system_label;
ALTER TABLE ledger_accounts ALTER COLUMN user_id SET NOT NULL;

DROP TABLE IF EXISTS referrals;

DROP INDEX IF EXISTS users_referral_code_key;
ALTER TABLE users DROP COLUMN IF EXISTS referral_code;
