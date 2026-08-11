DROP TABLE IF EXISTS ops_alerts;
DROP TABLE IF EXISTS admin_risk_actions;
DROP TABLE IF EXISTS admin_support_notes;
DROP TABLE IF EXISTS feature_flags;
DROP TABLE IF EXISTS game_configs;
DROP TABLE IF EXISTS admin_runtime_state;
DROP TABLE IF EXISTS market_rotations;
DROP TABLE IF EXISTS withdrawal_approvals;
DROP TABLE IF EXISTS admin_pending_actions;
DROP TABLE IF EXISTS admin_idempotency;
DROP TRIGGER IF EXISTS admin_audit_no_delete ON admin_audit_events;
DROP TRIGGER IF EXISTS admin_audit_no_update ON admin_audit_events;
DROP FUNCTION IF EXISTS admin_append_only();
DROP TABLE IF EXISTS admin_audit_events;
DROP TABLE IF EXISTS admin_auth_sessions;
DROP TABLE IF EXISTS admin_webauthn_ceremonies;
DROP TABLE IF EXISTS admin_webauthn_credentials;
DROP TABLE IF EXISTS admin_accounts;

ALTER TABLE daily_tasks
    DROP COLUMN IF EXISTS enabled,
    DROP COLUMN IF EXISTS max_completions_per_user,
    DROP COLUMN IF EXISTS ends_at,
    DROP COLUMN IF EXISTS starts_at,
    DROP COLUMN IF EXISTS reward_amount,
    DROP COLUMN IF EXISTS reward_type,
    DROP COLUMN IF EXISTS trigger;

DROP INDEX IF EXISTS items_code_key;
ALTER TABLE items
    DROP COLUMN IF EXISTS allowed_currency,
    DROP COLUMN IF EXISTS content_state,
    DROP COLUMN IF EXISTS season,
    DROP COLUMN IF EXISTS description,
    DROP COLUMN IF EXISTS code;

ALTER TABLE deposits
    DROP COLUMN IF EXISTS credited_ledger_tx_id,
    DROP COLUMN IF EXISTS flags,
    DROP COLUMN IF EXISTS required_confirmations,
    DROP COLUMN IF EXISTS confirmations,
    DROP COLUMN IF EXISTS recipient,
    DROP COLUMN IF EXISTS sender,
    DROP COLUMN IF EXISTS network,
    DROP COLUMN IF EXISTS token;

ALTER TABLE withdrawals
    DROP COLUMN IF EXISTS reject_reason,
    DROP COLUMN IF EXISTS reject_reason_code,
    DROP COLUMN IF EXISTS release_ledger_tx_id,
    DROP COLUMN IF EXISTS reserved_ledger_tx_id,
    DROP COLUMN IF EXISTS wallet_address;
