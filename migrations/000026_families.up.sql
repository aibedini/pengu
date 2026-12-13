-- Families: small player-made groups (up to 30) inside a district.
CREATE TABLE families (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        citext NOT NULL UNIQUE CHECK (char_length(name) BETWEEN 3 AND 24),
    tag         citext NOT NULL UNIQUE CHECK (char_length(tag) BETWEEN 2 AND 4),
    district_id int NOT NULL REFERENCES districts(id),
    open        boolean NOT NULL DEFAULT true,
    motto       text NOT NULL DEFAULT '' CHECK (char_length(motto) <= 120),
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX families_district_idx ON families (district_id);

CREATE TABLE family_members (
    user_id   uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    family_id uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
    role      text NOT NULL DEFAULT 'MEMBER' CHECK (role IN ('BOSS', 'UNDERBOSS', 'MEMBER')),
    joined_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX family_members_family_idx ON family_members (family_id);
-- Exactly one boss per family.
CREATE UNIQUE INDEX family_one_boss_idx ON family_members (family_id) WHERE role = 'BOSS';

CREATE TABLE family_requests (
    family_id  uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (family_id, user_id)
);
CREATE INDEX family_requests_user_idx ON family_requests (user_id);

CREATE TABLE family_messages (
    id         bigserial PRIMARY KEY,
    family_id  uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
    sender_id  uuid REFERENCES users(id) ON DELETE SET NULL,
    body       text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX family_messages_family_idx ON family_messages (family_id, id DESC);

-- A member asks the family to help a running build; each help cuts its time.
CREATE TABLE family_help_requests (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    family_id  uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    queue_id   uuid NOT NULL UNIQUE REFERENCES build_queue(id) ON DELETE CASCADE,
    helps      int NOT NULL DEFAULT 0,
    max_helps  int NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX family_help_family_idx ON family_help_requests (family_id, created_at DESC);

CREATE TABLE family_helps (
    request_id uuid NOT NULL REFERENCES family_help_requests(id) ON DELETE CASCADE,
    helper_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day        date NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (request_id, helper_id)
);
CREATE INDEX family_helps_helper_day_idx ON family_helps (helper_id, day);
