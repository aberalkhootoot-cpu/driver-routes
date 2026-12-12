'use strict';
// بيجهّز حساب Cloudflare أول مرة: قاعدة بيانات D1 + مخزن صور KV + دومين workers.dev،
// وبيحط الـ IDs في wrangler.jsonc (في نسخة الـ CI بس). آمن إنه يتشغل كل مرة.
// محتاج: CLOUDFLARE_API_TOKEN، واختياري CLOUDFLARE_ACCOUNT_ID.
const fs = require('node:fs');
const path = require('node:path');

const API = (process.env.CF_API_BASE || 'https://api.cloudflare.com/client/v4').replace(/\/$/, '');
const token = process.env.CLOUDFLARE_API_TOKEN;
const DB_NAME = 'driver-routes';
const KV_TITLE = 'driver-routes-photos';

async function cf(method, url, body) {
  const res = await fetch(API + url, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!data.success) {
    const msg = (data.errors || []).map((e) => `${e.code}: ${e.message}`).join('; ') || `HTTP ${res.status}`;
    const err = new Error(`${method} ${url} → ${msg}`);
    err.status = res.status;
    throw err;
  }
  return data.result;
}

(async () => {
  if (!token) throw new Error('CLOUDFLARE_API_TOKEN مش موجود (ضيفه في GitHub ← Settings ← Secrets ← Actions).');

  let account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!account) {
    const accounts = await cf('GET', '/accounts');
    if (accounts.length !== 1) throw new Error(`لقيت ${accounts.length} حسابات. ضيف CLOUDFLARE_ACCOUNT_ID.`);
    account = accounts[0].id;
  }
  console.log('Account OK');

  const dbs = await cf('GET', `/accounts/${account}/d1/database?name=${DB_NAME}`);
  let db = dbs.find((d) => d.name === DB_NAME);
  if (!db) { db = await cf('POST', `/accounts/${account}/d1/database`, { name: DB_NAME }); console.log('Created D1 database'); }
  const dbId = db.uuid;

  const kvs = await cf('GET', `/accounts/${account}/storage/kv/namespaces?per_page=100`);
  let kv = kvs.find((k) => k.title === KV_TITLE);
  if (!kv) { kv = await cf('POST', `/accounts/${account}/storage/kv/namespaces`, { title: KV_TITLE }); console.log('Created KV namespace'); }

  let sub = await cf('GET', `/accounts/${account}/workers/subdomain`).then((r) => r.subdomain).catch(() => null);
  if (!sub) {
    const wanted = (process.env.WORKERS_SUBDOMAIN || `orders-${account.slice(0, 6)}`).toLowerCase();
    sub = (await cf('PUT', `/accounts/${account}/workers/subdomain`, { subdomain: wanted })).subdomain;
    console.log('Created workers.dev subdomain');
  }

  const file = path.join(__dirname, '..', 'wrangler.jsonc');
  let cfg = fs.readFileSync(file, 'utf8');
  cfg = cfg.replace(/("database_id":\s*")[^"]*(")/, `$1${dbId}$2`).replace(/("id":\s*")[^"]*(")/, `$1${kv.id}$2`);
  fs.writeFileSync(file, cfg);

  const url = `https://driver-routes.${sub}.workers.dev`;
  console.log(`App URL: ${url}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### التطبيق\n- السواق: ${url}\n- الأوبريشن: ${url}/admin\n`);
  }
})().catch((e) => { console.error(`❌ ${e.message}`); process.exit(1); });
