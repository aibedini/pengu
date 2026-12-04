-- City-building core (phase 1): islands, cities with lazily-accrued
-- resources, buildings per slot, a timed build queue, and a generic table of
-- scheduled events processed by workers with FOR UPDATE SKIP LOCKED.
--
-- City resources are in-game materials: never withdrawable, never
-- convertible to Cash/USDT. They are therefore outside the money ledger
-- (PROJECT_RULES "money never changes without ledger"); any future
-- conversion into Cash must go through ledger.Post.
--
-- Amounts are stored in milli-units (1 unit = 1000) so hourly production
-- accrues exactly per millisecond without rounding drift.

CREATE TABLE islands (
    id        serial PRIMARY KEY,
    name      text NOT NULL UNIQUE,
    x         int NOT NULL,
    y         int NOT NULL,
    luxury    text NOT NULL CHECK (luxury IN ('fish', 'stone', 'crystal', 'salt')),
    UNIQUE (x, y)
);

INSERT INTO islands (name, x, y, luxury) VALUES
    ('Floe Point',   10, 10, 'fish'),
    ('Granite Shelf', 12, 10, 'stone'),
    ('Shimmer Isle', 10, 12, 'crystal'),
    ('Brine Rock',   12, 12, 'salt');

CREATE TABLE cities (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    island_id      int NOT NULL REFERENCES islands(id),
    name           text NOT NULL,
    ice_milli      bigint NOT NULL DEFAULT 0 CHECK (ice_milli >= 0),
    fish_milli     bigint NOT NULL DEFAULT 0 CHECK (fish_milli >= 0),
    stone_milli    bigint NOT NULL DEFAULT 0 CHECK (stone_milli >= 0),
    crystal_milli  bigint NOT NULL DEFAULT 0 CHECK (crystal_milli >= 0),
    salt_milli     bigint NOT NULL DEFAULT 0 CHECK (salt_milli >= 0),
    resources_at   timestamptz NOT NULL DEFAULT now(),
    created_at     timestamptz NOT NULL DEFAULT now()
);
-- Phase 1: one city per player. Drop this index when colonisation ships.
CREATE UNIQUE INDEX cities_one_per_user_idx ON cities(user_id);
CREATE INDEX cities_island_id_idx ON cities(island_id);

CREATE TABLE city_buildings (
    city_id   uuid NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
    slot      smallint NOT NULL CHECK (slot >= 0 AND slot < 12),
    building  text NOT NULL,
    level     int NOT NULL CHECK (level >= 1),
    PRIMARY KEY (city_id, slot),
    UNIQUE (city_id, building)
);

CREATE TABLE build_queue (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    city_id       uuid NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
    slot          smallint NOT NULL,
    building      text NOT NULL,
    target_level  int NOT NULL CHECK (target_level >= 1),
    cost          jsonb NOT NULL,
    status        text NOT NULL DEFAULT 'BUILDING' CHECK (status IN ('BUILDING', 'DONE')),
    started_at    timestamptz NOT NULL,
    finishes_at   timestamptz NOT NULL,
    completed_at  timestamptz,
    CHECK (finishes_at > started_at)
);
-- Phase 1: one construction at a time per city.
CREATE UNIQUE INDEX build_queue_one_active_idx ON build_queue(city_id) WHERE status = 'BUILDING';
CREATE INDEX build_queue_city_id_idx ON build_queue(city_id);

CREATE TABLE scheduled_events (
    id            bigserial PRIMARY KEY,
    kind          text NOT NULL,
    ref_id        uuid NOT NULL,
    city_id       uuid REFERENCES cities(id) ON DELETE CASCADE,
    due_at        timestamptz NOT NULL,
    status        text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'DONE')),
    created_at    timestamptz NOT NULL DEFAULT now(),
    processed_at  timestamptz,
    UNIQUE (kind, ref_id)
);
CREATE INDEX scheduled_events_due_idx ON scheduled_events(due_at) WHERE status = 'PENDING';
