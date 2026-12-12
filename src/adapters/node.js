'use strict';
/** قاعدة البيانات والصور على Node: SQLite في ملف، والصور في فولدر. */
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { SCHEMA } = require('../schema');

function openDb(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const raw = new DatabaseSync(dbPath);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  for (const sql of SCHEMA) raw.exec(sql);
  // ترقيات للجداول القديمة
  const driverCols = raw.prepare('PRAGMA table_info(drivers)').all().map((c) => c.name);
  if (!driverCols.includes('lang')) raw.exec("ALTER TABLE drivers ADD COLUMN lang TEXT NOT NULL DEFAULT 'ar'");

  const clean = (row) => (row ? { ...row } : row ?? null);
  return {
    raw,
    async get(sql, ...args) { return clean(raw.prepare(sql).get(...args)); },
    async all(sql, ...args) { return raw.prepare(sql).all(...args).map(clean); },
    async run(sql, ...args) {
      const r = raw.prepare(sql).run(...args);
      return { lastId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    /** كذا أمر مع بعض: يا كلهم يتنفذوا يا ولا واحد. */
    async batch(list) {
      raw.exec('BEGIN');
      try {
        for (const [sql, args = []] of list) raw.prepare(sql).run(...args);
        raw.exec('COMMIT');
      } catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
  };
}

function fileStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return {
    async put(name, data, contentType) {
      await fs.promises.writeFile(path.join(dir, name), Buffer.from(data));
      await fs.promises.writeFile(path.join(dir, `${name}.type`), contentType || 'application/octet-stream');
    },
    async get(name) {
      try {
        const body = await fs.promises.readFile(path.join(dir, name));
        const contentType = await fs.promises.readFile(path.join(dir, `${name}.type`), 'utf8').catch(() => guessType(name));
        return { body, contentType };
      } catch { return null; }
    },
  };
}

function guessType(name) {
  const ext = path.extname(name).toLowerCase();
  return { '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.heic': 'image/heic' }[ext] || 'image/jpeg';
}

module.exports = { openDb, fileStore };
