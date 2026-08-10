-- PENGU initial schema (Phase 3/4 foundation).
-- All later phases (ledger, matchmaking, fights, economy) build on these tables.

CREATE EXTENSION IF NOT EXISTS pgcrypto;  -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS citext;    -- case-insensitive usernames

-- === Identity & sessions ===

CREATE TABLE users (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    username      citext NOT NULL UNIQUE,
    password_hash text   NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_id_idx ON sessions(user_id);
CREATE INDEX sessions_expires_at_idx ON sessions(expires_at);

CREATE TABLE admin_sessions (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_sessions_user_id_idx ON admin_sessions(user_id);
CREATE INDEX admin_sessions_expires_at_idx ON admin_sessions(expires_at);

-- === Admission / capacity ===

CREATE TABLE admissions (
    user_id           uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    status            text NOT NULL DEFAULT 'WAITLISTED'
                      CHECK (status IN ('WAITLISTED', 'INVITED', 'ACTIVE', 'SUSPENDED')),
    waitlist_position int CHECK (waitlist_position IS NULL OR waitlist_position > 0),
    invited_at        timestamptz,
    invite_expires_at timestamptz,
    activated_at      timestamptz,
    suspended_at      timestamptz
);
-- Monotonic, gap-free-enough waitlist ordering; only waitlisted rows hold a position.
CREATE UNIQUE INDEX admissions_waitlist_position_idx
    ON admissions(waitlist_position) WHERE waitlist_position IS NOT NULL;
CREATE INDEX admissions_status_idx ON admissions(status);

-- Single-row counter for transactional capacity checks (SELECT ... FOR UPDATE).
CREATE TABLE capacity_counters (
    id           boolean PRIMARY KEY DEFAULT true CHECK (id),
    active_count int NOT NULL DEFAULT 0 CHECK (active_count >= 0)
);
INSERT INTO capacity_counters (id, active_count) VALUES (true, 0);

-- === Wallets & deposits ===

CREATE TABLE wallets (
    user_id   uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    address   text NOT NULL UNIQUE,
    linked_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE deposits (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tx_hash       text NOT NULL UNIQUE,
    amount_usdt   numeric(20, 6) CHECK (amount_usdt IS NULL OR amount_usdt >= 0),
    status        text NOT NULL DEFAULT 'PENDING'
                  CHECK (status IN ('PENDING', 'CONFIRMING', 'CREDITED', 'REJECTED')),
    reject_reason text,
    created_at    timestamptz NOT NULL DEFAULT now(),
    credited_at   timestamptz
);
CREATE INDEX deposits_user_id_idx ON deposits(user_id);
CREATE INDEX deposits_status_idx ON deposits(status);

-- === Ledger (double-entry, append-only) ===

CREATE TABLE ledger_accounts (
    id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    currency text NOT NULL CHECK (currency IN ('CASH_COINS', 'VOUCHER_COINS')),
    UNIQUE (user_id, currency)
);

CREATE TABLE ledger_transactions (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    idempotency_key text NOT NULL UNIQUE,
    reason          text NOT NULL,
    metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ledger_entries (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id uuid NOT NULL REFERENCES ledger_transactions(id) ON DELETE CASCADE,
    account_id     uuid NOT NULL REFERENCES ledger_accounts(id) ON DELETE RESTRICT,
    amount         bigint NOT NULL,  -- signed; non-negative sums enforced at domain level
    created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ledger_entries_transaction_id_idx ON ledger_entries(transaction_id);
CREATE INDEX ledger_entries_account_id_idx ON ledger_entries(account_id);

-- Append-only: forbid UPDATE/DELETE on ledger_entries.
CREATE OR REPLACE FUNCTION ledger_entries_append_only() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'ledger_entries is append-only: % not allowed', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_entries_no_update
    BEFORE UPDATE ON ledger_entries
    FOR EACH ROW EXECUTE FUNCTION ledger_entries_append_only();
CREATE TRIGGER ledger_entries_no_delete
    BEFORE DELETE ON ledger_entries
    FOR EACH ROW EXECUTE FUNCTION ledger_entries_append_only();

-- === Items, inventory, loadouts ===

CREATE TABLE items (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name          text NOT NULL,
    slot          text NOT NULL CHECK (slot IN ('HEAD', 'BODY', 'GADGET', 'TACTIC')),
    rarity        text NOT NULL CHECK (rarity IN ('COMMON', 'RARE', 'EPIC', 'LEGENDARY')),
    asset_url     text,
    base_power    int NOT NULL DEFAULT 0 CHECK (base_power >= 0),
    base_guard    int NOT NULL DEFAULT 0 CHECK (base_guard >= 0),
    base_speed    int NOT NULL DEFAULT 0 CHECK (base_speed >= 0),
    base_tactics  int NOT NULL DEFAULT 0 CHECK (base_tactics >= 0),
    effect        text,
    price_cash    int NOT NULL DEFAULT 0 CHECK (price_cash >= 0),
    price_voucher int NOT NULL DEFAULT 0 CHECK (price_voucher >= 0),
    active        boolean NOT NULL DEFAULT true
);

CREATE TABLE inventory (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_id     uuid NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
    acquired_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, item_id)
);
CREATE INDEX inventory_item_id_idx ON inventory(item_id);

CREATE TABLE loadouts (
    user_id        uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    head_item_id   uuid REFERENCES items(id) ON DELETE SET NULL,
    body_item_id   uuid REFERENCES items(id) ON DELETE SET NULL,
    gadget_item_id uuid REFERENCES items(id) ON DELETE SET NULL,
    tactic_item_id uuid REFERENCES items(id) ON DELETE SET NULL,
    updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE loadout_locks (
    user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    locked_for date NOT NULL
);

-- === Player progression ===

CREATE TABLE player_stats (
    user_id       uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    level         int NOT NULL DEFAULT 1 CHECK (level >= 1),
    xp            bigint NOT NULL DEFAULT 0 CHECK (xp >= 0),
    power         int NOT NULL DEFAULT 0 CHECK (power >= 0),
    guard         int NOT NULL DEFAULT 0 CHECK (guard >= 0),
    speed         int NOT NULL DEFAULT 0 CHECK (speed >= 0),
    tactics       int NOT NULL DEFAULT 0 CHECK (tactics >= 0),
    combat_rating int NOT NULL DEFAULT 0 CHECK (combat_rating >= 0),
    mmr           int NOT NULL DEFAULT 1000,
    updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE daily_tasks (
    key                text PRIMARY KEY,
    title              text NOT NULL,
    description        text NOT NULL,
    reward_xp          int NOT NULL DEFAULT 0 CHECK (reward_xp >= 0),
    reward_voucher     int NOT NULL DEFAULT 0 CHECK (reward_voucher >= 0),
    reward_prep_points int NOT NULL DEFAULT 0 CHECK (reward_prep_points >= 0),
    target             int NOT NULL DEFAULT 1 CHECK (target >= 1)
);

CREATE TABLE daily_task_progress (
    user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    task_key     text NOT NULL REFERENCES daily_tasks(key) ON DELETE CASCADE,
    day          date NOT NULL,
    progress     int NOT NULL DEFAULT 0 CHECK (progress >= 0),
    completed_at timestamptz,
    PRIMARY KEY (user_id, task_key, day)
);

-- === Matchmaking & fights ===

CREATE TABLE matchmaking_snapshots (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    night         date NOT NULL,
    user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mmr           int NOT NULL,
    combat_rating int NOT NULL,
    level         int NOT NULL,
    loadout       jsonb NOT NULL DEFAULT '{}'::jsonb,
    risk_score    numeric(10, 4) NOT NULL DEFAULT 0 CHECK (risk_score >= 0),
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX matchmaking_snapshots_night_idx ON matchmaking_snapshots(night);
CREATE INDEX matchmaking_snapshots_user_id_idx ON matchmaking_snapshots(user_id);

CREATE TABLE fights (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    night          date NOT NULL,
    config_version text NOT NULL,
    seed           bigint NOT NULL,
    status         text NOT NULL DEFAULT 'PENDING'
                   CHECK (status IN ('PENDING', 'FIGHTING', 'SETTLED', 'CANCELLED')),
    settled_at     timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fights_night_idx ON fights(night);
-- At most one fight may be settled at any given instant.
CREATE UNIQUE INDEX fights_settled_at_idx ON fights(settled_at) WHERE settled_at IS NOT NULL;

CREATE TABLE fight_players (
    fight_id     uuid NOT NULL REFERENCES fights(id) ON DELETE CASCADE,
    user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    side         text NOT NULL CHECK (side IN ('PLAYER', 'OPPONENT')),
    result       text CHECK (result IN ('WIN', 'LOSS', 'DRAW')),
    coins_delta  bigint NOT NULL DEFAULT 0,
    xp_delta     bigint NOT NULL DEFAULT 0,
    rating_delta int NOT NULL DEFAULT 0,
    PRIMARY KEY (fight_id, user_id)
);
CREATE INDEX fight_players_user_id_idx ON fight_players(user_id);

CREATE TABLE fight_events (
    fight_id uuid NOT NULL REFERENCES fights(id) ON DELETE CASCADE,
    seq      int NOT NULL CHECK (seq >= 0),
    type     text NOT NULL CHECK (type IN ('ATTACK', 'DEFEND', 'COUNTER', 'EFFECT', 'DAMAGE', 'HEAL', 'END')),
    actor    text NOT NULL CHECK (actor IN ('PLAYER', 'OPPONENT', 'SYSTEM')),
    data     jsonb NOT NULL DEFAULT '{}'::jsonb,
    PRIMARY KEY (fight_id, seq)
);

CREATE TABLE ratings (
    user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    mmr        int NOT NULL DEFAULT 1000,
    wins       int NOT NULL DEFAULT 0 CHECK (wins >= 0),
    losses     int NOT NULL DEFAULT 0 CHECK (losses >= 0),
    draws      int NOT NULL DEFAULT 0 CHECK (draws >= 0),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- === Withdrawals ===

CREATE TABLE withdrawals (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount_coins bigint NOT NULL CHECK (amount_coins > 0),
    amount_usdt  numeric(20, 6) NOT NULL CHECK (amount_usdt >= 0),
    fee_usdt     numeric(20, 6) NOT NULL CHECK (fee_usdt >= 0),
    status       text NOT NULL DEFAULT 'REQUESTED'
                 CHECK (status IN ('REQUESTED', 'PENDING_REVIEW', 'APPROVED', 'BROADCAST', 'CONFIRMED', 'REJECTED', 'CANCELLED')),
    tx_hash      text,
    decided_by   uuid REFERENCES users(id) ON DELETE SET NULL,
    decided_at   timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX withdrawals_user_id_idx ON withdrawals(user_id);
CREATE INDEX withdrawals_status_idx ON withdrawals(status);

-- === Audit ===

CREATE TABLE audit_logs (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    action        text NOT NULL,
    target_type   text,
    target_id     text,
    metadata      jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_actor_user_id_idx ON audit_logs(actor_user_id);
CREATE INDEX audit_logs_created_at_idx ON audit_logs(created_at);
