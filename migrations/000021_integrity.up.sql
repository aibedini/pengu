-- Fight integrity (fight engine phase 5): linked-account clusters and
-- tank-watch flags.

-- Keyed hash (HMAC with SESSION_SECRET) of each IP a user signed in from.
-- The raw IP is never stored.
CREATE TABLE login_ips (
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ip_hash    text NOT NULL,
    first_seen timestamptz NOT NULL DEFAULT now(),
    last_seen  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, ip_hash)
);
CREATE INDEX login_ips_hash_idx ON login_ips(ip_hash);

-- Accounts that look like one person (referral chain, shared deposit or
-- withdrawal wallet, shared sign-in IP among a few accounts). Rebuilt
-- before each night's pairing; same-cluster accounts never fight.
CREATE TABLE account_clusters (
    user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    cluster_id text NOT NULL,
    reasons    text[] NOT NULL DEFAULT '{}',
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_clusters_cluster_idx ON account_clusters(cluster_id);

-- Tank-watch: signs that a fighter may be losing on purpose to move
-- coins to someone. Flags are for admin review only; nothing is automatic.
CREATE TABLE risk_flags (
    id          bigserial PRIMARY KEY,
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    other_id    uuid REFERENCES users(id) ON DELETE CASCADE,
    kind        text NOT NULL CHECK (kind IN ('REPEAT_LOSS_TO_SAME', 'LOSS_STREAK', 'SHARED_IP_FIGHT')),
    night       date NOT NULL,
    detail      jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at  timestamptz NOT NULL DEFAULT now(),
    resolved_at timestamptz,
    resolved_by uuid REFERENCES admin_accounts(id),
    resolution  text,
    UNIQUE (user_id, kind, night)
);
CREATE INDEX risk_flags_open_idx ON risk_flags(created_at DESC) WHERE resolved_at IS NULL;
