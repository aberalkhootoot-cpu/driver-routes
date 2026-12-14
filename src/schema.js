'use strict';
/** جداول قاعدة البيانات (SQLite على Node، وD1 على Cloudflare). كل أمر لوحده. */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS drivers (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    phone       TEXT NOT NULL UNIQUE,
    pin         TEXT NOT NULL,
    active      INTEGER NOT NULL DEFAULT 1,
    lang        TEXT NOT NULL DEFAULT 'ar',
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS stops (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    external_ref     TEXT,
    type             TEXT NOT NULL DEFAULT 'delivery' CHECK (type IN ('delivery','pickup')),
    customer_name    TEXT NOT NULL,
    phone            TEXT,
    address          TEXT,
    maps_url         TEXT,
    lat              REAL NOT NULL,
    lng              REAL NOT NULL,
    cod_amount       REAL NOT NULL DEFAULT 0,
    pieces           INTEGER NOT NULL DEFAULT 1,
    notes            TEXT,
    photos           TEXT NOT NULL DEFAULT '[]',
    driver_id        INTEGER REFERENCES drivers(id) ON DELETE SET NULL,
    date             TEXT NOT NULL,
    seq              INTEGER,
    depends_on       INTEGER REFERENCES stops(id) ON DELETE SET NULL,
    status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','failed')),
    fail_reason      TEXT,
    collected_amount REAL,
    proof_photo      TEXT,
    completed_at     TEXT,
    created_at       TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  'CREATE INDEX IF NOT EXISTS idx_stops_driver_date ON stops(driver_id, date)',
  'CREATE INDEX IF NOT EXISTS idx_stops_ref ON stops(external_ref)',
  `CREATE TABLE IF NOT EXISTS route_points (
    driver_id INTEGER NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    start_lat REAL NOT NULL, start_lng REAL NOT NULL,
    end_lat REAL NOT NULL, end_lng REAL NOT NULL,
    PRIMARY KEY (driver_id, date)
  )`,
  `CREATE TABLE IF NOT EXISTS stop_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    stop_id INTEGER NOT NULL,
    driver_id INTEGER,
    before_status TEXT NOT NULL,
    after_status TEXT NOT NULL,
    before_cash REAL,
    after_cash REAL,
    recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  'CREATE INDEX IF NOT EXISTS idx_stop_history_stop ON stop_history(stop_id, id)',
  `CREATE TRIGGER IF NOT EXISTS record_stop_status AFTER UPDATE OF status, collected_amount ON stops
    WHEN OLD.status IS NOT NEW.status OR OLD.collected_amount IS NOT NEW.collected_amount
    BEGIN
      INSERT INTO stop_history (stop_id, driver_id, before_status, after_status, before_cash, after_cash)
      VALUES (OLD.id, OLD.driver_id, OLD.status, NEW.status, OLD.collected_amount, NEW.collected_amount);
    END`,
  `CREATE TABLE IF NOT EXISTS driver_stop_actions (
    id TEXT PRIMARY KEY,
    stop_id INTEGER NOT NULL,
    driver_id INTEGER NOT NULL,
    status TEXT NOT NULL,
    reason TEXT,
    cash REAL NOT NULL,
    proof TEXT
  )`,
  `CREATE TRIGGER IF NOT EXISTS apply_driver_stop_action AFTER INSERT ON driver_stop_actions
    BEGIN
      UPDATE stops SET status = NEW.status, fail_reason = NEW.reason, collected_amount = NEW.cash,
        proof_photo = COALESCE(NEW.proof, proof_photo), completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
        updated_at = datetime('now') WHERE id = NEW.stop_id;
    END`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token       TEXT PRIMARY KEY,
    driver_id   INTEGER NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
];

module.exports = { SCHEMA };
