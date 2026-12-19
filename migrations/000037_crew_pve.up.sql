-- More lots (22) for ten new buildings, four new crew jobs, street gangs
-- (computer enemies every player can fight) and the weekly district boss.

ALTER TABLE hideout_buildings DROP CONSTRAINT IF EXISTS hideout_buildings_slot_check;
ALTER TABLE hideout_buildings ADD CONSTRAINT hideout_buildings_slot_check CHECK (slot >= 0 AND slot < 22);

ALTER TABLE hideouts
    ADD COLUMN crew_shooters   int NOT NULL DEFAULT 0 CHECK (crew_shooters >= 0),
    ADD COLUMN crew_bodyguards int NOT NULL DEFAULT 0 CHECK (crew_bodyguards >= 0),
    ADD COLUMN crew_drivers    int NOT NULL DEFAULT 0 CHECK (crew_drivers >= 0),
    ADD COLUMN crew_lawyers    int NOT NULL DEFAULT 0 CHECK (crew_lawyers >= 0);

-- Each player climbs their own ladder of street gangs (level 1-30).
CREATE TABLE player_gangs (
    user_id   uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    level     int  NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 31),
    next_at   timestamptz NOT NULL DEFAULT now(),
    wins      int  NOT NULL DEFAULT 0,
    fights    int  NOT NULL DEFAULT 0
);

-- One boss per district per week (week = Monday, game time).
CREATE TABLE district_bosses (
    id          bigserial PRIMARY KEY,
    district_id int  NOT NULL REFERENCES districts(id),
    week        date NOT NULL,
    boss        text NOT NULL,
    max_hp      bigint NOT NULL CHECK (max_hp > 0),
    hp          bigint NOT NULL CHECK (hp >= 0),
    defeated_at timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (district_id, week)
);

CREATE TABLE boss_hits (
    boss_id  bigint NOT NULL REFERENCES district_bosses(id) ON DELETE CASCADE,
    user_id  uuid   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    damage   bigint NOT NULL DEFAULT 0,
    hits     int    NOT NULL DEFAULT 0,
    day      date   NOT NULL,
    day_hits int    NOT NULL DEFAULT 0,
    reward   bigint,
    PRIMARY KEY (boss_id, user_id)
);
CREATE INDEX boss_hits_damage_idx ON boss_hits (boss_id, damage DESC);
