-- Cosmetics («ظاهر»): profile frames and name colours. Never fight power.
-- Earned from the invite ladder, the season pass, events or VIP.
CREATE TABLE player_cosmetics (
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key         text NOT NULL,
    source      text NOT NULL,
    acquired_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, key)
);

CREATE TABLE player_style (
    user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    frame      text,
    name_color text,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Invite ladder rewards already paid (key: tier:N, lvl5:<uid>, lvl10:<uid>).
CREATE TABLE referral_rewards (
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key        text NOT NULL,
    fish       int  NOT NULL DEFAULT 0,
    cosmetic   text,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, key)
);

-- Shareable result cards: a short public code with a server-made snapshot.
CREATE TABLE share_cards (
    code       text PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind       text NOT NULL,
    ref_id     text NOT NULL,
    payload    jsonb NOT NULL,
    views      int  NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, kind, ref_id)
);
