CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE users (
    id BIGSERIAL PRIMARY KEY,
    phone TEXT NOT NULL UNIQUE,
    name TEXT,
    lang TEXT NOT NULL DEFAULT 'ha' CHECK (lang IN ('ha', 'en')),
    is_admin BOOLEAN NOT NULL DEFAULT FALSE,
    fiber_pubkey TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE login_codes (
    phone TEXT PRIMARY KEY,
    code_hash TEXT NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE fields (
    id BIGSERIAL PRIMARY KEY,
    owner_id BIGINT NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    crop TEXT NOT NULL CHECK (crop IN ('tomato', 'onion', 'pepper', 'rice', 'maize', 'sorghum', 'millet', 'soybean', 'cowpea', 'groundnut', 'wheat')),
    season TEXT NOT NULL CHECK (season IN ('rainy', 'dry')),
    planted_on DATE,
    boundary geometry(Polygon, 4326) NOT NULL,
    hectares DOUBLE PRECISION NOT NULL,
    mgrs_tile TEXT NOT NULL,
    auto_scan BOOLEAN NOT NULL DEFAULT FALSE,
    auto_scan_days INT NOT NULL DEFAULT 5 CHECK (auto_scan_days BETWEEN 3 AND 30),
    alert_on_change_only BOOLEAN NOT NULL DEFAULT TRUE,
    next_auto_scan_on DATE,
    caretaker_bonus_ngn INT NOT NULL DEFAULT 0 CHECK (caretaker_bonus_ngn >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX fields_owner_idx ON fields (owner_id, id);
CREATE INDEX fields_boundary_idx ON fields USING GIST (boundary);
CREATE INDEX fields_auto_scan_idx ON fields (next_auto_scan_on) WHERE auto_scan;

CREATE TABLE field_caretakers (
    field_id BIGINT NOT NULL REFERENCES fields(id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (field_id, user_id)
);
CREATE INDEX field_caretakers_user_idx ON field_caretakers (user_id);

CREATE TABLE caretaker_invites (
    token TEXT PRIMARY KEY,
    field_id BIGINT NOT NULL REFERENCES fields(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_by BIGINT REFERENCES users(id)
);

CREATE TABLE payments (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT REFERENCES users(id),
    field_id BIGINT REFERENCES fields(id) ON DELETE SET NULL,
    purpose TEXT NOT NULL CHECK (purpose IN ('scan', 'budget', 'bonus', 'refund')),
    direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
    amount_ngn INT NOT NULL CHECK (amount_ngn >= 0),
    amount_shannons BIGINT NOT NULL CHECK (amount_shannons >= 0),
    rail TEXT NOT NULL DEFAULT 'fiber' CHECK (rail = 'fiber'),
    rail_ref TEXT,
    request TEXT,
    counterparty TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'expired', 'cancelled')),
    expires_at TIMESTAMPTZ,
    settle_ms INT,
    error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    settled_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX payments_rail_ref_idx ON payments (rail, rail_ref) WHERE rail_ref IS NOT NULL;
CREATE INDEX payments_user_idx ON payments (user_id, id DESC);
CREATE INDEX payments_pending_idx ON payments (id) WHERE status = 'pending';

CREATE TABLE scans (
    id BIGSERIAL PRIMARY KEY,
    field_id BIGINT NOT NULL REFERENCES fields(id) ON DELETE CASCADE,
    trigger TEXT NOT NULL CHECK (trigger IN ('manual', 'auto', 'admin')),
    status TEXT NOT NULL CHECK (status IN ('awaiting_payment', 'queued', 'processing', 'done', 'failed', 'no_clear_image', 'cancelled')),
    scene_id TEXT,
    acquired_at TIMESTAMPTZ,
    cloud_fraction DOUBLE PRECISION,
    price_ngn INT NOT NULL DEFAULT 0,
    payment_id BIGINT REFERENCES payments(id),
    previous_scan_id BIGINT REFERENCES scans(id),
    growth JSONB,
    summary JSONB,
    image_corners JSONB,
    health_png BYTEA,
    change_png BYTEA,
    ndvi_grid BYTEA,
    error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ
);
CREATE INDEX scans_field_idx ON scans (field_id, id DESC);
CREATE INDEX scans_status_idx ON scans (status, id);

CREATE TABLE reports (
    id BIGSERIAL PRIMARY KEY,
    scan_id BIGINT NOT NULL UNIQUE REFERENCES scans(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('pending', 'done', 'failed')),
    severity TEXT,
    content JSONB,
    model TEXT,
    error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE budgets (
    id BIGSERIAL PRIMARY KEY,
    field_id BIGINT NOT NULL REFERENCES fields(id) ON DELETE CASCADE,
    cap_ngn INT NOT NULL CHECK (cap_ngn > 0),
    balance_ngn INT NOT NULL DEFAULT 0 CHECK (balance_ngn >= 0),
    status TEXT NOT NULL CHECK (status IN ('awaiting_funding', 'active', 'closed')),
    funding_payment_id BIGINT REFERENCES payments(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    closed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX budgets_open_idx ON budgets (field_id) WHERE status <> 'closed';

CREATE TABLE budget_entries (
    id BIGSERIAL PRIMARY KEY,
    budget_id BIGINT NOT NULL REFERENCES budgets(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('fund', 'scan', 'bonus', 'refund')),
    amount_ngn INT NOT NULL,
    scan_id BIGINT REFERENCES scans(id),
    payment_id BIGINT REFERENCES payments(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX budget_entries_budget_idx ON budget_entries (budget_id, id);

CREATE TABLE jobs (
    id BIGSERIAL PRIMARY KEY,
    kind TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
    dedupe_key TEXT,
    run_after TIMESTAMPTZ NOT NULL DEFAULT now(),
    attempts INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 3,
    locked_at TIMESTAMPTZ,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ
);
CREATE INDEX jobs_ready_idx ON jobs (run_after, id) WHERE status = 'queued';
CREATE UNIQUE INDEX jobs_dedupe_idx ON jobs (dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('queued', 'running');

CREATE TABLE pest_calendar (
    id BIGSERIAL PRIMARY KEY,
    crop TEXT NOT NULL,
    name TEXT NOT NULL,
    name_ha TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('pest', 'disease', 'weed')),
    months INT[] NOT NULL,
    region TEXT NOT NULL DEFAULT 'Northern Nigeria',
    signs TEXT NOT NULL,
    checks TEXT NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (crop, name, region)
);

CREATE TABLE outbreak_alerts (
    id BIGSERIAL PRIMARY KEY,
    crop TEXT NOT NULL,
    centre geometry(Point, 4326) NOT NULL,
    radius_km DOUBLE PRECISION NOT NULL,
    fields_weakened INT NOT NULL,
    fields_total INT NOT NULL,
    likely_pest_id BIGINT REFERENCES pest_calendar(id),
    summary TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX outbreak_alerts_created_idx ON outbreak_alerts (created_at DESC, id DESC);

CREATE TABLE outbreak_alert_fields (
    alert_id BIGINT NOT NULL REFERENCES outbreak_alerts(id) ON DELETE CASCADE,
    field_id BIGINT NOT NULL REFERENCES fields(id) ON DELETE CASCADE,
    weakened BOOLEAN NOT NULL,
    PRIMARY KEY (alert_id, field_id)
);
CREATE INDEX outbreak_alert_fields_field_idx ON outbreak_alert_fields (field_id, alert_id DESC);

CREATE TABLE app_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
