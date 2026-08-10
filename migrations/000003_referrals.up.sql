-- PENGU referrals + ledger system accounts (Phase 5).

-- === Referral codes on users ===

ALTER TABLE users ADD COLUMN referral_code text;

-- Backfill existing users with unique human-friendly codes
-- (alphabet excludes ambiguous chars: 0/O, 1/I/L).
DO $$
DECLARE
    u     record;
    code  text;
    tries int;
BEGIN
    FOR u IN SELECT id FROM users WHERE referral_code IS NULL LOOP
        tries := 0;
        LOOP
            SELECT string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', floor(random() * 32 + 1)::int, 1), '')
              INTO code
              FROM generate_series(1, 8);
            BEGIN
                UPDATE users SET referral_code = code WHERE id = u.id;
                EXIT;
            EXCEPTION WHEN unique_violation THEN
                tries := tries + 1;
                IF tries >= 10 THEN
                    RAISE EXCEPTION 'could not generate unique referral code for user %', u.id;
                END IF;
            END;
        END LOOP;
    END LOOP;
END $$;

ALTER TABLE users ALTER COLUMN referral_code SET NOT NULL;
CREATE UNIQUE INDEX users_referral_code_key ON users(referral_code);

-- === Referrals ===

CREATE TABLE referrals (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    referrer_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    referred_user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,  -- one referrer per user, ever
    created_at       timestamptz NOT NULL DEFAULT now(),
    activated_at     timestamptz,
    reward_paid      boolean NOT NULL DEFAULT false
);
CREATE INDEX referrals_referrer_user_id_idx ON referrals(referrer_user_id);

-- === Ledger system accounts (mint source / burn sink) ===

-- System accounts have no owning user.
ALTER TABLE ledger_accounts ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE ledger_accounts ADD COLUMN system_label text;
CREATE UNIQUE INDEX ledger_accounts_system_label_key ON ledger_accounts(system_label) WHERE system_label IS NOT NULL;

INSERT INTO ledger_accounts (id, user_id, currency, system_label) VALUES
    ('00000000-0000-0000-0000-000000000001', NULL, 'CASH_COINS',    'SYSTEM_SOURCE_CASH'),
    ('00000000-0000-0000-0000-000000000002', NULL, 'VOUCHER_COINS', 'SYSTEM_SOURCE_VOUCHER'),
    ('00000000-0000-0000-0000-000000000003', NULL, 'CASH_COINS',    'SYSTEM_SINK_CASH'),
    ('00000000-0000-0000-0000-000000000004', NULL, 'VOUCHER_COINS', 'SYSTEM_SINK_VOUCHER')
ON CONFLICT (id) DO NOTHING;

-- === Daily task prep points earned per completion ===

ALTER TABLE daily_task_progress
    ADD COLUMN prep_points_earned int NOT NULL DEFAULT 0 CHECK (prep_points_earned >= 0);
