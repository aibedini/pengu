-- Streak freezes: a missed day eats a freeze instead of the streak.
ALTER TABLE player_streaks ADD COLUMN freezes int NOT NULL DEFAULT 1 CHECK (freezes BETWEEN 0 AND 2);

-- Vacation mode: one row per player, the latest vacation.
CREATE TABLE player_vacations (
    user_id   uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    starts_at timestamptz NOT NULL,
    ends_at   timestamptz NOT NULL,
    ended_at  timestamptz
);

-- Comeback gifts: a welcome back after days away.
CREATE TABLE comeback_gifts (
    user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day       date NOT NULL,
    days_away int  NOT NULL,
    fish      int  NOT NULL,
    PRIMARY KEY (user_id, day)
);
