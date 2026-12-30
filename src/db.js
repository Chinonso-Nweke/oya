const { Pool } = require("pg");
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL || "") ? false : { rejectUnauthorized: false },
  max: 8,
});
async function init() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS oya_stops (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'stop' CHECK (kind IN ('stop','terminal','brt','rail','jetty','landmark')),
      area TEXT NOT NULL DEFAULT '',
      landmark TEXT NOT NULL DEFAULT '',
      lat DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN 6.2 AND 6.8),
      lng DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN 2.6 AND 4.0),
      device TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS oya_stops_name ON oya_stops (lower(name));
    CREATE TABLE IF NOT EXISTS oya_legs (
      id SERIAL PRIMARY KEY,
      from_stop INT NOT NULL REFERENCES oya_stops(id) ON DELETE CASCADE,
      to_stop INT NOT NULL REFERENCES oya_stops(id) ON DELETE CASCADE,
      mode TEXT NOT NULL CHECK (mode IN ('danfo','bus','brt','keke','okada','taxi','train','ferry')),
      vehicle TEXT NOT NULL DEFAULT '',
      route_group TEXT NOT NULL DEFAULT '',
      device TEXT,
      source TEXT NOT NULL DEFAULT 'community',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (from_stop, to_stop, mode, vehicle)
    );
    CREATE TABLE IF NOT EXISTS oya_reports (
      id BIGSERIAL PRIMARY KEY,
      leg_id INT NOT NULL REFERENCES oya_legs(id) ON DELETE CASCADE,
      device TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('submit','confirm','flag')),
      fare INT CHECK (fare IS NULL OR (fare >= 0 AND fare <= 100000)),
      minutes INT CHECK (minutes IS NULL OR (minutes > 0 AND minutes <= 600)),
      note TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS oya_reports_leg ON oya_reports (leg_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS oya_reports_device ON oya_reports (device, created_at DESC);
    CREATE TABLE IF NOT EXISTS oya_users (
      id SERIAL PRIMARY KEY,
      email TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      pass_hash TEXT NOT NULL,
      verified BOOLEAN NOT NULL DEFAULT false,
      failed INT NOT NULL DEFAULT 0,
      locked_until TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS oya_users_email ON oya_users (lower(email));
    CREATE TABLE IF NOT EXISTS oya_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INT NOT NULL REFERENCES oya_users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS oya_sessions_user ON oya_sessions (user_id);
    ALTER TABLE oya_users ADD COLUMN IF NOT EXISTS verify_hash TEXT;
    ALTER TABLE oya_users ADD COLUMN IF NOT EXISTS verify_expires TIMESTAMPTZ;
    ALTER TABLE oya_users ADD COLUMN IF NOT EXISTS verify_tries INT NOT NULL DEFAULT 0;
    ALTER TABLE oya_stops ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE oya_legs ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE oya_reports ADD COLUMN IF NOT EXISTS period TEXT NOT NULL DEFAULT 'any';
    CREATE TABLE IF NOT EXISTS oya_abuse (
      id SERIAL PRIMARY KEY,
      target TEXT NOT NULL CHECK (target IN ('stop','leg')),
      target_id INT NOT NULL,
      device TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      resolved BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS oya_abuse_open ON oya_abuse (resolved, target, target_id);
    CREATE TABLE IF NOT EXISTS oya_notes (
      id SERIAL PRIMARY KEY,
      leg_id INT NOT NULL REFERENCES oya_legs(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('traffic','queue','not_running','closed')),
      device TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS oya_notes_leg ON oya_notes (leg_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS oya_trips (
      token TEXT PRIMARY KEY,
      device TEXT NOT NULL,
      from_name TEXT NOT NULL,
      to_name TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      lat DOUBLE PRECISION,
      lng DOUBLE PRECISION,
      ended BOOLEAN NOT NULL DEFAULT false,
      pinged_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE TABLE IF NOT EXISTS oya_places (
      id SERIAL PRIMARY KEY,
      stop_id INT NOT NULL REFERENCES oya_stops(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('food','pharmacy','market','shop','salon','repair','money','other')),
      note TEXT NOT NULL DEFAULT '',
      device TEXT NOT NULL,
      hidden BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS oya_places_unique ON oya_places (stop_id, lower(name));
    CREATE TABLE IF NOT EXISTS oya_place_ratings (
      place_id INT NOT NULL REFERENCES oya_places(id) ON DELETE CASCADE,
      device TEXT NOT NULL,
      stars INT NOT NULL CHECK (stars BETWEEN 1 AND 5),
      comment TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (place_id, device)
    );
    ALTER TABLE oya_abuse DROP CONSTRAINT IF EXISTS oya_abuse_target_check;
    ALTER TABLE oya_abuse ADD CONSTRAINT oya_abuse_target_check CHECK (target IN ('stop','leg','place'));
    CREATE TABLE IF NOT EXISTS oya_resets (
      id SERIAL PRIMARY KEY,
      user_id INT NOT NULL REFERENCES oya_users(id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL,
      tries INT NOT NULL DEFAULT 0,
      expires_at TIMESTAMPTZ NOT NULL,
      used BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}
module.exports = { pool, init };
