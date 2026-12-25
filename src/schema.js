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
  `CREATE TABLE IF NOT EXISTS dispatch_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS warehouses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    lat REAL NOT NULL,
    lng REAL NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS cash_alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    stop_id INTEGER NOT NULL,
    driver_id INTEGER NOT NULL,
    expected_cents INTEGER NOT NULL,
    entered_cents INTEGER NOT NULL,
    reported_at TEXT NOT NULL,
    closed_at TEXT
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_alert_open ON cash_alerts(stop_id, driver_id)
    WHERE closed_at IS NULL`,
  `CREATE TRIGGER IF NOT EXISTS close_cash_alert_on_delivery AFTER UPDATE OF status ON stops
    WHEN NEW.status = 'done'
    BEGIN
      UPDATE cash_alerts SET closed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE stop_id = NEW.id AND closed_at IS NULL;
    END`,
  `CREATE TABLE IF NOT EXISTS cash_handovers (
    id TEXT PRIMARY KEY,
    driver_id INTEGER NOT NULL,
    cents INTEGER NOT NULL CHECK (cents > 0),
    received_by TEXT NOT NULL,
    received_at TEXT NOT NULL,
    date TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_cash_handovers_driver_date ON cash_handovers(driver_id, date)',
  `CREATE TRIGGER IF NOT EXISTS record_legacy_cash_before_update BEFORE UPDATE OF collected_amount ON stops
    WHEN OLD.collected_amount > 0 AND OLD.collected_amount IS NOT NEW.collected_amount
      AND NOT EXISTS (SELECT 1 FROM stop_history h WHERE h.stop_id = OLD.id AND h.before_cash IS NOT h.after_cash)
    BEGIN
      INSERT INTO stop_history (stop_id, driver_id, before_status, after_status, before_cash, after_cash, recorded_at)
      VALUES (OLD.id, OLD.driver_id, 'pending', OLD.status, NULL, OLD.collected_amount,
        COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', OLD.completed_at), strftime('%Y-%m-%dT%H:%M:%fZ', OLD.updated_at)));
    END`,
  `CREATE VIEW IF NOT EXISTS dispatch_cash_activity AS
    SELECT driver_id, recorded_at,
      ROUND(COALESCE(after_cash, 0) * 100) - ROUND(COALESCE(before_cash, 0) * 100) AS cents
    FROM stop_history WHERE before_cash IS NOT after_cash
    UNION ALL
    SELECT s.driver_id, COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', s.completed_at),
      strftime('%Y-%m-%dT%H:%M:%fZ', s.updated_at)), ROUND(s.collected_amount * 100)
    FROM stops s
    WHERE s.collected_amount > 0 AND NOT EXISTS (
      SELECT 1 FROM stop_history h WHERE h.stop_id = s.id AND h.before_cash IS NOT h.after_cash
    )`,
  `CREATE TABLE IF NOT EXISTS stop_reschedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    stop_id INTEGER NOT NULL,
    from_date TEXT NOT NULL,
    to_date TEXT NOT NULL,
    previous_status TEXT NOT NULL,
    reason TEXT,
    recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  'CREATE INDEX IF NOT EXISTS idx_stop_reschedules_stop ON stop_reschedules(stop_id, id)',
  `CREATE TRIGGER IF NOT EXISTS record_stop_reschedule AFTER UPDATE OF date, status ON stops
    WHEN (OLD.date <> NEW.date OR OLD.status = 'failed') AND OLD.status IN ('pending', 'failed')
      AND NEW.status = 'pending'
    BEGIN
      INSERT INTO stop_reschedules (stop_id, from_date, to_date, previous_status, reason)
      VALUES (NEW.id, OLD.date, NEW.date, OLD.status, OLD.fail_reason);
    END`,
  'CREATE INDEX IF NOT EXISTS idx_stop_history_cash ON stop_history(recorded_at, driver_id) WHERE before_cash IS NOT after_cash',
  `CREATE TABLE IF NOT EXISTS driver_tracking (
    driver_id INTEGER PRIMARY KEY REFERENCES drivers(id) ON DELETE CASCADE,
    tracking_id TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    stopped_at INTEGER,
    lat REAL,
    lng REAL,
    accuracy REAL,
    sampled_at INTEGER,
    sample_tracking_id TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS login_failures (
    phone TEXT NOT NULL,
    at INTEGER NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_login_failures_phone ON login_failures(phone, at)',
  `CREATE TABLE IF NOT EXISTS driver_tracking_starts (
    id TEXT PRIMARY KEY,
    driver_id INTEGER NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
    started_at INTEGER NOT NULL
  )`,
  `CREATE TRIGGER IF NOT EXISTS start_driver_tracking AFTER INSERT ON driver_tracking_starts
    BEGIN
      INSERT INTO driver_tracking (driver_id, tracking_id, started_at)
      VALUES (NEW.driver_id, NEW.id, NEW.started_at)
      ON CONFLICT(driver_id) DO UPDATE SET tracking_id=excluded.tracking_id,
        started_at=excluded.started_at, stopped_at=NULL;
    END`,
];

module.exports = { SCHEMA };
