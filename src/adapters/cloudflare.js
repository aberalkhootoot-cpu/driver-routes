'use strict';
/** قاعدة البيانات والصور على Cloudflare: D1 للبيانات، وKV للصور. */
const { SCHEMA } = require('../schema');

let schemaReady = null;

function d1Db(d1) {
  const stmt = (sql, args) => d1.prepare(sql).bind(...args.map((a) => (a === undefined ? null : a)));
  const ensure = () => {
    if (!schemaReady) {
      schemaReady = d1.batch(SCHEMA.map((sql) => d1.prepare(sql))).catch((e) => { schemaReady = null; throw e; });
    }
    return schemaReady;
  };
  return {
    async get(sql, ...args) { await ensure(); return (await stmt(sql, args).first()) ?? null; },
    async all(sql, ...args) { await ensure(); return (await stmt(sql, args).all()).results; },
    async run(sql, ...args) {
      await ensure();
      const r = await stmt(sql, args).run();
      return { lastId: Number(r.meta.last_row_id), changes: Number(r.meta.changes) };
    },
    async batch(list) {
      await ensure();
      if (list.length) await d1.batch(list.map(([sql, args = []]) => stmt(sql, args)));
    },
  };
}

function kvFiles(kv) {
  return {
    async put(name, data, contentType) { await kv.put(name, data, { metadata: { contentType } }); },
    async get(name) {
      const r = await kv.getWithMetadata(name, { type: 'arrayBuffer' });
      return r && r.value ? { body: r.value, contentType: r.metadata?.contentType || 'image/jpeg' } : null;
    },
  };
}

module.exports = { d1Db, kvFiles };
