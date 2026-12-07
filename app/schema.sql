-- Skema database CASIO Activity Recap (PostgreSQL 14+)
-- Aman dijalankan berulang kali (idempotent).

CREATE TABLE IF NOT EXISTS schools (
    id          SERIAL PRIMARY KEY,
    name        TEXT NOT NULL,
    level       TEXT NOT NULL CHECK (level IN ('SMP', 'SMA', 'SMK', 'MA', 'MTs', 'Universitas')),
    city        TEXT NOT NULL,
    province    TEXT NOT NULL,
    UNIQUE (name, city)
);

CREATE TABLE IF NOT EXISTS people (
    id               SERIAL PRIMARY KEY,
    full_name        TEXT NOT NULL,
    role             TEXT NOT NULL CHECK (role IN ('student', 'teacher', 'judge', 'admin')),
    school_id        INT REFERENCES schools(id),
    grade            TEXT,
    -- UU PDP Pasal 25: data anak butuh persetujuan orang tua/wali
    guardian_consent BOOLEAN NOT NULL DEFAULT FALSE,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS people_school_idx ON people(school_id);

CREATE TABLE IF NOT EXISTS events (
    id           SERIAL PRIMARY KEY,
    slug         TEXT UNIQUE NOT NULL,
    title        TEXT NOT NULL,
    kind         TEXT NOT NULL CHECK (kind IN ('training', 'competition', 'program')),
    start_date   DATE NOT NULL,
    end_date     DATE,
    location     TEXT,
    province     TEXT,
    description  TEXT,
    source_url   TEXT,
    quota        INT CHECK (quota IS NULL OR quota >= 0),
    seats_left   INT CHECK (seats_left IS NULL OR seats_left >= 0),
    views        BIGINT NOT NULL DEFAULT 0,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_date_idx ON events(start_date DESC);

CREATE TABLE IF NOT EXISTS registrations (
    id          BIGSERIAL PRIMARY KEY,
    event_id    INT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    person_id   INT NOT NULL REFERENCES people(id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (event_id, person_id)
);

-- Nilai lomba. Kolom version dipakai untuk optimistic locking.
CREATE TABLE IF NOT EXISTS scores (
    id          BIGSERIAL PRIMARY KEY,
    event_id    INT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    person_id   INT NOT NULL REFERENCES people(id),
    round       TEXT NOT NULL DEFAULT 'final',
    score       NUMERIC(6, 2) NOT NULL CHECK (score >= 0 AND score <= 100),
    version     INT NOT NULL DEFAULT 1,
    judged_by   TEXT,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (event_id, person_id, round)
);
CREATE INDEX IF NOT EXISTS scores_event_round_idx ON scores(event_id, round, score DESC);

CREATE TABLE IF NOT EXISTS score_history (
    id          BIGSERIAL PRIMARY KEY,
    score_id    BIGINT NOT NULL REFERENCES scores(id) ON DELETE CASCADE,
    old_score   NUMERIC(6, 2),
    new_score   NUMERIC(6, 2) NOT NULL,
    version     INT NOT NULL,
    judged_by   TEXT,
    changed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Leaderboard dihitung di depan oleh worker, dibaca O(k) oleh API.
CREATE TABLE IF NOT EXISTS leaderboard (
    event_id     INT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    round        TEXT NOT NULL,
    rank         INT NOT NULL,
    person_id    INT NOT NULL REFERENCES people(id),
    full_name    TEXT NOT NULL,
    school_name  TEXT,
    score        NUMERIC(6, 2) NOT NULL,
    computed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (event_id, round, person_id)
);
CREATE INDEX IF NOT EXISTS leaderboard_rank_idx ON leaderboard(event_id, round, rank);

CREATE TABLE IF NOT EXISTS media (
    id           BIGSERIAL PRIMARY KEY,
    event_id     INT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    filename     TEXT NOT NULL,
    stored_name  TEXT NOT NULL,
    mime         TEXT,
    size_bytes   BIGINT,
    width        INT,
    height       INT,
    thumb_sm     TEXT,
    thumb_md     TEXT,
    status       TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'ready', 'failed')),
    -- foto yang menampilkan siswa hanya tampil publik jika ada persetujuan
    public       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS media_event_idx ON media(event_id, id);

-- Poin guru (seperti CASIO Teacher Point): setiap aktivitas = satu baris.
CREATE TABLE IF NOT EXISTS teacher_points (
    id          BIGSERIAL PRIMARY KEY,
    person_id   INT NOT NULL REFERENCES people(id),
    activity    TEXT NOT NULL,
    points      INT NOT NULL CHECK (points > 0),
    event_id    INT REFERENCES events(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS teacher_points_person_idx ON teacher_points(person_id);

CREATE TABLE IF NOT EXISTS certificates (
    id          BIGSERIAL PRIMARY KEY,
    event_id    INT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    person_id   INT NOT NULL REFERENCES people(id),
    code        TEXT UNIQUE NOT NULL,
    file_name   TEXT NOT NULL,
    issued_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (event_id, person_id)
);

-- Antrian tugas. Worker mengambil dengan FOR UPDATE SKIP LOCKED.
CREATE TABLE IF NOT EXISTS jobs (
    id           BIGSERIAL PRIMARY KEY,
    kind         TEXT NOT NULL,
    payload      JSONB NOT NULL DEFAULT '{}'::jsonb,
    status       TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
    priority     INT NOT NULL DEFAULT 100,          -- angka kecil = lebih dulu
    dedupe_key   TEXT,                              -- cegah tugas kembar di antrian
    attempts     INT NOT NULL DEFAULT 0,
    worker       TEXT,
    result       JSONB,
    error        TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    started_at   TIMESTAMPTZ,
    finished_at  TIMESTAMPTZ
);
-- Jumlah peserta menurut artikel resmi (kolom ditambahkan belakangan).
ALTER TABLE events ADD COLUMN IF NOT EXISTS reported_participants INT;

-- Video & story (permintaan CASIO: posting cerita kegiatan beserta video).
ALTER TABLE media ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'image';
ALTER TABLE media ADD COLUMN IF NOT EXISTS duration_s REAL;
ALTER TABLE media ADD COLUMN IF NOT EXISTS video_file TEXT;
ALTER TABLE media ALTER COLUMN event_id DROP NOT NULL;   -- media boleh milik story tanpa kegiatan
CREATE INDEX IF NOT EXISTS media_event_idx ON media (event_id, id);

CREATE TABLE IF NOT EXISTS stories (
    id             BIGSERIAL PRIMARY KEY,
    event_id       INT REFERENCES events(id) ON DELETE SET NULL,
    title          TEXT NOT NULL,
    body           TEXT NOT NULL DEFAULT '',
    author         TEXT NOT NULL DEFAULT 'Tim CASIO Education Indonesia',
    status         TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published')),
    views          BIGINT NOT NULL DEFAULT 0,
    version        INT NOT NULL DEFAULT 1,      -- optimistic locking saat dua admin mengedit
    published_at   TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stories_feed_idx ON stories (status, published_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS stories_event_idx ON stories (event_id);

CREATE TABLE IF NOT EXISTS story_media (
    story_id  BIGINT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    media_id  BIGINT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
    position  INT NOT NULL DEFAULT 0,
    PRIMARY KEY (story_id, media_id)
);

CREATE INDEX IF NOT EXISTS jobs_queue_idx ON jobs(status, priority, id);
CREATE UNIQUE INDEX IF NOT EXISTS jobs_dedupe_idx ON jobs(dedupe_key) WHERE status = 'queued';

-- Total poin guru: materialized view, disegarkan CONCURRENTLY oleh worker.
CREATE MATERIALIZED VIEW IF NOT EXISTS teacher_points_mv AS
    SELECT p.id AS person_id, p.full_name, s.name AS school_name, s.province,
           COALESCE(SUM(tp.points), 0)::BIGINT AS total_points,
           COUNT(tp.id)::INT AS activities
    FROM people p
    LEFT JOIN schools s ON s.id = p.school_id
    LEFT JOIN teacher_points tp ON tp.person_id = p.id
    WHERE p.role = 'teacher'
    GROUP BY p.id, p.full_name, s.name, s.province;
CREATE UNIQUE INDEX IF NOT EXISTS teacher_points_mv_pk ON teacher_points_mv(person_id);
CREATE INDEX IF NOT EXISTS teacher_points_mv_rank ON teacher_points_mv(total_points DESC);
