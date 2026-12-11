'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function openDb(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS drivers (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL,
      phone       TEXT NOT NULL UNIQUE,
      pin         TEXT NOT NULL,
      active      INTEGER NOT NULL DEFAULT 1,
      lang        TEXT NOT NULL DEFAULT 'ar',
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stops (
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
    );
    CREATE INDEX IF NOT EXISTS idx_stops_driver_date ON stops(driver_id, date);
    CREATE INDEX IF NOT EXISTS idx_stops_ref ON stops(external_ref);

    CREATE TABLE IF NOT EXISTS sessions (
      token       TEXT PRIMARY KEY,
      driver_id   INTEGER NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  // ترقيات للجداول القديمة
  const driverCols = db.prepare('PRAGMA table_info(drivers)').all().map((c) => c.name);
  if (!driverCols.includes('lang')) db.exec("ALTER TABLE drivers ADD COLUMN lang TEXT NOT NULL DEFAULT 'ar'");
  return db;
}

module.exports = { openDb };
