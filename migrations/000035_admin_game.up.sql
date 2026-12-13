-- Game administration: more admin roles, player sanctions (ban / mute),
-- and per-admin guided-tour progress.

ALTER TABLE admin_accounts DROP CONSTRAINT IF EXISTS admin_accounts_role_check;
ALTER TABLE admin_accounts ADD CONSTRAINT admin_accounts_role_check CHECK (role IN (
    'SUPER_ADMIN','OPERATIONS_ADMIN','FINANCE_ADMIN','RISK_ADMIN','CONTENT_ADMIN','READ_ONLY',
    'GAME_MASTER','SUPPORT','MODERATOR'));

-- A sanction is a time-boxed (or permanent, until IS NULL) restriction on a
-- player. BAN blocks every signed-in request and keeps the player out of the
-- nightly fight; MUTE blocks sending messages (DMs, district and family chat).
-- Rows are never deleted: lifting sets lifted_at, so the history stays.
CREATE TABLE player_sanctions (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind        text NOT NULL CHECK (kind IN ('BAN', 'MUTE')),
    reason      text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 2000),
    public_note text NOT NULL DEFAULT '' CHECK (char_length(public_note) <= 300),
    admin_id    uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    until       timestamptz,
    lifted_at   timestamptz,
    lifted_by   uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    lift_reason text
);
CREATE INDEX player_sanctions_user_idx ON player_sanctions (user_id, created_at DESC);
CREATE INDEX player_sanctions_live_idx ON player_sanctions (user_id, kind) WHERE lifted_at IS NULL;

CREATE TABLE admin_tours (
    admin_id uuid NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
    tour     text NOT NULL CHECK (char_length(tour) BETWEEN 1 AND 60),
    seen_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (admin_id, tour)
);
