-- Friends: a player follows another («رفیق»). Mutual when both follow.
CREATE TABLE friends (
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    friend_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, friend_id),
    CHECK (user_id <> friend_id)
);
CREATE INDEX friends_friend_idx ON friends (friend_id);
