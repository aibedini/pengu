-- Secure /admin/v1 foundation and operational data model.
-- Version 000008 intentionally leaves room for 000007_wallet_operations,
-- which exists in the parallel backend checkout and can be merged safely.

CREATE TABLE admin_accounts (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    display_name       text NOT NULL CHECK (length(trim(display_name)) BETWEEN 2 AND 100),
    handle             citext NOT NULL UNIQUE CHECK (handle ~ '^[a-zA-Z0-9_.-]{3,40}$'),
    role               text NOT NULL CHECK (role IN ('SUPER_ADMIN','OPERATIONS_ADMIN','FINANCE_ADMIN','RISK_ADMIN','CONTENT_ADMIN','READ_ONLY')),
    status             text NOT NULL DEFAULT 'INVITED' CHECK (status IN ('ACTIVE','INVITED','DISABLED')),
    enrollment_hash    text,
    enrollment_expires_at timestamptz,
    created_by         uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    created_at         timestamptz NOT NULL DEFAULT now(),
    last_active_at     timestamptz
);

CREATE TABLE admin_webauthn_credentials (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id        uuid NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
    credential_id   bytea NOT NULL UNIQUE,
    credential      jsonb NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    last_used_at    timestamptz
);
CREATE INDEX admin_webauthn_credentials_admin_idx ON admin_webauthn_credentials(admin_id);

CREATE TABLE admin_webauthn_ceremonies (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id     uuid NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
    purpose      text NOT NULL CHECK (purpose IN ('LOGIN','REGISTER','STEP_UP')),
    session_data jsonb NOT NULL,
    expires_at   timestamptz NOT NULL,
    used_at      timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_webauthn_ceremonies_expiry_idx ON admin_webauthn_ceremonies(expires_at) WHERE used_at IS NULL;

CREATE TABLE admin_auth_sessions (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id       uuid NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
    token_hash     text NOT NULL UNIQUE,
    authenticated_at timestamptz NOT NULL DEFAULT now(),
    step_up_at     timestamptz NOT NULL DEFAULT now(),
    expires_at     timestamptz NOT NULL,
    revoked_at     timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_auth_sessions_admin_idx ON admin_auth_sessions(admin_id);
CREATE INDEX admin_auth_sessions_active_idx ON admin_auth_sessions(token_hash, expires_at) WHERE revoked_at IS NULL;

CREATE TABLE admin_audit_events (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id    uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    action      text NOT NULL,
    target_type text NOT NULL,
    target_id   text NOT NULL,
    reason      text NOT NULL,
    reference   text,
    request_id  text NOT NULL,
    metadata    jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_audit_events_created_idx ON admin_audit_events(created_at DESC);
CREATE INDEX admin_audit_events_target_idx ON admin_audit_events(target_type, target_id, created_at DESC);

CREATE OR REPLACE FUNCTION admin_append_only() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION '% is append-only: % not allowed', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER admin_audit_no_update BEFORE UPDATE ON admin_audit_events
    FOR EACH ROW EXECUTE FUNCTION admin_append_only();
CREATE TRIGGER admin_audit_no_delete BEFORE DELETE ON admin_audit_events
    FOR EACH ROW EXECUTE FUNCTION admin_append_only();

CREATE TABLE admin_idempotency (
    admin_id       uuid NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
    idempotency_key text NOT NULL,
    request_hash   text NOT NULL,
    status_code    int,
    response_body  jsonb,
    created_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (admin_id, idempotency_key)
);

CREATE TABLE admin_pending_actions (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    action            text NOT NULL,
    target_type       text NOT NULL,
    target_id         text NOT NULL,
    payload           jsonb NOT NULL,
    requested_by      uuid NOT NULL REFERENCES admin_accounts(id) ON DELETE RESTRICT,
    approved_by       uuid REFERENCES admin_accounts(id) ON DELETE RESTRICT,
    status            text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','EXECUTED','EXPIRED')),
    expires_at        timestamptz NOT NULL,
    created_at        timestamptz NOT NULL DEFAULT now(),
    executed_at       timestamptz,
    CHECK (approved_by IS NULL OR approved_by <> requested_by)
);

CREATE TABLE withdrawal_approvals (
    withdrawal_id uuid NOT NULL REFERENCES withdrawals(id) ON DELETE CASCADE,
    admin_id      uuid NOT NULL REFERENCES admin_accounts(id) ON DELETE RESTRICT,
    approved_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (withdrawal_id, admin_id)
);

ALTER TABLE withdrawals
    ADD COLUMN IF NOT EXISTS wallet_address text,
    ADD COLUMN IF NOT EXISTS reserved_ledger_tx_id uuid REFERENCES ledger_transactions(id),
    ADD COLUMN IF NOT EXISTS release_ledger_tx_id uuid REFERENCES ledger_transactions(id),
    ADD COLUMN IF NOT EXISTS reject_reason_code text,
    ADD COLUMN IF NOT EXISTS reject_reason text;

ALTER TABLE deposits
    ADD COLUMN IF NOT EXISTS token text NOT NULL DEFAULT 'USDT',
    ADD COLUMN IF NOT EXISTS network text NOT NULL DEFAULT 'BSC_TESTNET',
    ADD COLUMN IF NOT EXISTS sender text,
    ADD COLUMN IF NOT EXISTS recipient text,
    ADD COLUMN IF NOT EXISTS confirmations int NOT NULL DEFAULT 0 CHECK (confirmations >= 0),
    ADD COLUMN IF NOT EXISTS required_confirmations int NOT NULL DEFAULT 15 CHECK (required_confirmations >= 0),
    ADD COLUMN IF NOT EXISTS flags jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS credited_ledger_tx_id uuid REFERENCES ledger_transactions(id);

ALTER TABLE items
    ADD COLUMN IF NOT EXISTS code text,
    ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS season text NOT NULL DEFAULT 'GENESIS',
    ADD COLUMN IF NOT EXISTS content_state text NOT NULL DEFAULT 'ACTIVE'
        CHECK (content_state IN ('DRAFT','REVIEW','SCHEDULED','ACTIVE','ARCHIVED')),
    ADD COLUMN IF NOT EXISTS allowed_currency text NOT NULL DEFAULT 'CASH'
        CHECK (allowed_currency IN ('CASH','VOUCHER'));
UPDATE items SET code = upper(regexp_replace(name, '[^a-zA-Z0-9]+', '_', 'g')) || '_V1' WHERE code IS NULL;
ALTER TABLE items ALTER COLUMN code SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS items_code_key ON items(code);

CREATE TABLE market_rotations (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name         text NOT NULL,
    state        text NOT NULL DEFAULT 'DRAFT' CHECK (state IN ('DRAFT','REVIEW','SCHEDULED','ACTIVE','ARCHIVED')),
    item_codes   jsonb NOT NULL DEFAULT '[]'::jsonb,
    starts_at    timestamptz NOT NULL,
    ends_at      timestamptz,
    created_by   uuid REFERENCES admin_accounts(id),
    reviewed_by  uuid REFERENCES admin_accounts(id),
    published_at timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE daily_tasks
    ADD COLUMN IF NOT EXISTS trigger text NOT NULL DEFAULT 'LOGIN',
    ADD COLUMN IF NOT EXISTS reward_type text NOT NULL DEFAULT 'XP',
    ADD COLUMN IF NOT EXISTS reward_amount int NOT NULL DEFAULT 0 CHECK (reward_amount >= 0),
    ADD COLUMN IF NOT EXISTS starts_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS ends_at timestamptz NOT NULL DEFAULT (now() + interval '10 years'),
    ADD COLUMN IF NOT EXISTS max_completions_per_user int NOT NULL DEFAULT 1 CHECK (max_completions_per_user > 0),
    ADD COLUMN IF NOT EXISTS enabled boolean NOT NULL DEFAULT true;

CREATE TABLE admin_runtime_state (
    key        text PRIMARY KEY,
    value      jsonb NOT NULL,
    updated_by uuid REFERENCES admin_accounts(id),
    updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO admin_runtime_state (key, value) VALUES
    ('night_control', '{"paused":false,"pauseReason":null,"status":"READY","failedJobs":[]}'::jsonb),
    ('emergency:DEPOSITS', '{"key":"DEPOSITS","label":"Deposits","paused":false,"pausedBy":null,"pausedAt":null,"pauseReason":null}'::jsonb),
    ('emergency:WITHDRAWALS', '{"key":"WITHDRAWALS","label":"Withdrawals","paused":false,"pausedBy":null,"pausedAt":null,"pauseReason":null}'::jsonb),
    ('emergency:MARKETPLACE', '{"key":"MARKETPLACE","label":"Marketplace","paused":false,"pausedBy":null,"pausedAt":null,"pauseReason":null}'::jsonb),
    ('emergency:NEW_FIGHTS', '{"key":"NEW_FIGHTS","label":"New fights","paused":false,"pausedBy":null,"pausedAt":null,"pauseReason":null}'::jsonb),
    ('emergency:WAITLIST_ONLY', '{"key":"WAITLIST_ONLY","label":"Waitlist-only mode","paused":false,"pausedBy":null,"pausedAt":null,"pauseReason":null}'::jsonb)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE game_configs (
    version      text PRIMARY KEY,
    state        text NOT NULL DEFAULT 'DRAFT' CHECK (state IN ('DRAFT','PUBLISHED','SUPERSEDED')),
    values       jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_by   uuid REFERENCES admin_accounts(id),
    reviewed_by  uuid REFERENCES admin_accounts(id),
    published_at timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE feature_flags (
    key         text PRIMARY KEY,
    enabled     boolean NOT NULL DEFAULT false,
    description text NOT NULL DEFAULT '',
    updated_by  uuid REFERENCES admin_accounts(id),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO feature_flags (key, enabled, description) VALUES
    ('CRYPTO_DEPOSITS_ENABLED', true, 'Accept verified crypto deposits'),
    ('WITHDRAWALS_ENABLED', true, 'Allow new withdrawal requests'),
    ('MARKETPLACE_ENABLED', true, 'Allow marketplace purchases'),
    ('NEW_FIGHTS_ENABLED', true, 'Allow new fights')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE admin_support_notes (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    admin_id     uuid NOT NULL REFERENCES admin_accounts(id) ON DELETE RESTRICT,
    note         text NOT NULL CHECK (length(trim(note)) BETWEEN 1 AND 5000),
    escalated_to text CHECK (escalated_to IN ('FINANCE','RISK')),
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admin_risk_actions (
    user_id      uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    action       text NOT NULL CHECK (action IN ('OBSERVE','RESTRICT_WITHDRAWAL','MANUAL_REVIEW','SUSPEND')),
    reason_codes jsonb NOT NULL DEFAULT '[]'::jsonb,
    risk_score   int NOT NULL DEFAULT 0 CHECK (risk_score BETWEEN 0 AND 100),
    admin_id     uuid NOT NULL REFERENCES admin_accounts(id) ON DELETE RESTRICT,
    reason       text NOT NULL,
    updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ops_alerts (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    severity     text NOT NULL CHECK (severity IN ('CRITICAL','WARNING','INFO')),
    message      text NOT NULL,
    acknowledged boolean NOT NULL DEFAULT false,
    created_at   timestamptz NOT NULL DEFAULT now()
);

