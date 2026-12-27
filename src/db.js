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
  `);
}
module.exports = { pool, init };
