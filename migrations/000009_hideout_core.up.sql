-- Family hideouts (phase 1). Pengu is a penguin crime city: every player
-- runs a family from a hideout in one district of the city. Districts each
-- control one racket good; hideouts hold lazily-accrued goods, buildings
-- per slot, a timed build queue, and a generic table of scheduled events
-- processed by workers with FOR UPDATE SKIP LOCKED.
--
-- Hideout goods are in-game materials: never withdrawable, never
-- convertible to Cash/USDT. They are therefore outside the money ledger
-- (PROJECT_RULES "money never changes without ledger"); any future
-- conversion into Cash must go through ledger.Post.
--
-- Amounts are stored in milli-units (1 unit = 1000) so hourly production
-- accrues per millisecond without rounding drift.

CREATE TABLE districts (
    id      serial PRIMARY KEY,
    name    text NOT NULL UNIQUE,
    x       int NOT NULL,
    y       int NOT NULL,
    racket  text NOT NULL CHECK (racket IN ('ice', 'pearls', 'contraband', 'arms')),
    UNIQUE (x, y)
);

INSERT INTO districts (name, x, y, racket) VALUES
    ('Old Quarter', 0, 0, 'ice'),
    ('Pearl Row',   1, 0, 'pearls'),
    ('Dockside',    0, 1, 'contraband'),
    ('Iron Yard',   1, 1, 'arms');

CREATE TABLE hideouts (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    district_id      int NOT NULL REFERENCES districts(id),
    name             text NOT NULL,
    fish_milli       bigint NOT NULL DEFAULT 0 CHECK (fish_milli >= 0),
    ice_milli        bigint NOT NULL DEFAULT 0 CHECK (ice_milli >= 0),
    pearls_milli     bigint NOT NULL DEFAULT 0 CHECK (pearls_milli >= 0),
    contraband_milli bigint NOT NULL DEFAULT 0 CHECK (contraband_milli >= 0),
    arms_milli       bigint NOT NULL DEFAULT 0 CHECK (arms_milli >= 0),
    resources_at     timestamptz NOT NULL DEFAULT now(),
    created_at       timestamptz NOT NULL DEFAULT now()
);
-- Phase 1: one hideout per player. Drop this index when expansion ships.
CREATE UNIQUE INDEX hideouts_one_per_user_idx ON hideouts(user_id);
CREATE INDEX hideouts_district_id_idx ON hideouts(district_id);

CREATE TABLE hideout_buildings (
    hideout_id uuid NOT NULL REFERENCES hideouts(id) ON DELETE CASCADE,
    slot       smallint NOT NULL CHECK (slot >= 0 AND slot < 12),
    building   text NOT NULL,
    level      int NOT NULL CHECK (level >= 1),
    PRIMARY KEY (hideout_id, slot),
    UNIQUE (hideout_id, building)
);

CREATE TABLE build_queue (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hideout_id    uuid NOT NULL REFERENCES hideouts(id) ON DELETE CASCADE,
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
-- Phase 1: one construction at a time per hideout.
CREATE UNIQUE INDEX build_queue_one_active_idx ON build_queue(hideout_id) WHERE status = 'BUILDING';
CREATE INDEX build_queue_hideout_id_idx ON build_queue(hideout_id);

CREATE TABLE scheduled_events (
    id            bigserial PRIMARY KEY,
    kind          text NOT NULL,
    ref_id        uuid NOT NULL,
    hideout_id    uuid REFERENCES hideouts(id) ON DELETE CASCADE,
    due_at        timestamptz NOT NULL,
    status        text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'DONE')),
    created_at    timestamptz NOT NULL DEFAULT now(),
    processed_at  timestamptz,
    UNIQUE (kind, ref_id)
);
CREATE INDEX scheduled_events_due_idx ON scheduled_events(due_at) WHERE status = 'PENDING';
