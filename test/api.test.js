'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');

const KEY = 'test-key';
let server;
let base;
const hooks = [];

test.before(async () => {
  const config = {
    adminApiKey: KEY,
    uploadsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'up-')),
    routing: 'straight',
    depot: null,
    countryCode: '20',
    webhookUrl: 'http://hook.test/x',
  };
  const fetchImpl = async (url, opts) => {
    if (url === config.webhookUrl) { hooks.push(JSON.parse(opts.body)); return new Response('ok'); }
    throw new Error('no network in tests');
  };
  const app = createApp({ db: openDb(':memory:'), config, fetchImpl });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

const call = async (method, url, body, token = KEY) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};

test('full flow: driver, stops, optimize, driver app, done/failed', async () => {
  assert.equal((await call('GET', '/api/stops', null, 'wrong')).status, 401);

  const d = await call('POST', '/api/drivers', { name: 'أحمد', phone: '0100 123 4567', pin: '1234' });
  assert.equal(d.status, 201);
  assert.equal(d.body.phone, '01001234567');

  const date = '2026-12-11';
  const pickup = await call('POST', '/api/stops', {
    type: 'pickup', customer_name: 'مورد', maps_url: 'https://maps.google.com/?q=30.0,31.5',
    driver_id: d.body.id, date, external_ref: 'P-1',
  });
  assert.equal(pickup.status, 201, JSON.stringify(pickup.body));
  assert.equal(pickup.body.type, 'pickup');

  const bulk = await call('POST', '/api/stops/bulk', {
    stops: [
      { customer_name: 'عميل 1', phone: '01011111111', lat: 30.0, lng: 31.1, cod_amount: 250, pieces: 3, driver_phone: '01001234567', date },
      { customer_name: 'عميل 2', maps_url: 'https://www.google.com/maps/@30.0,31.3,15z', driver_id: d.body.id, date, depends_on_ref: 'P-1' },
      { customer_name: 'بدون مكان', date },
    ],
  });
  assert.equal(bulk.status, 201);
  assert.equal(bulk.body.created.length, 2);
  assert.equal(bulk.body.errors.length, 1);
  assert.equal(bulk.body.errors[0].index, 2);
  assert.equal(bulk.body.created[1].depends_on, pickup.body.id);

  const opt = await call('POST', '/api/routes/optimize', { driver_id: d.body.id, date, start: { lat: 30.0, lng: 31.0 } });
  assert.equal(opt.status, 200);
  const names = opt.body.stops.map((s) => s.customer_name);
  // التسليم لعميل 2 لازم بعد الاستلام من المورد
  assert.ok(names.indexOf('مورد') < names.indexOf('عميل 2'), names.join(','));
  assert.equal(names[0], 'عميل 1');
  assert.equal(opt.body.summary.cod_expected, 250);
  assert.ok(opt.body.google_maps_url.startsWith('https://www.google.com/maps/dir/'));

  // تطبيق السواق
  assert.equal((await call('POST', '/api/driver/login', { phone: '01001234567', pin: '0000' }, '')).status, 401);
  const login = await call('POST', '/api/driver/login', { phone: '+20 100 123 4567'.replace('+20 ', '0'), pin: '1234' }, '');
  assert.equal(login.status, 200);
  const tok = login.body.token;

  const route = await call('GET', `/api/driver/route?date=${date}`, null, tok);
  assert.equal(route.body.stops.length, 3);
  assert.equal(route.body.stops[0].seq, 1);

  const first = route.body.stops[0];
  const done = await call('POST', `/api/driver/stops/${first.id}/done`, { collected_amount: 250 }, tok);
  assert.equal(done.body.status, 'done');
  assert.equal(done.body.collected_amount, 250);

  const failed = await call('POST', `/api/driver/stops/${route.body.stops[1].id}/failed`, { reason: 'العميل مش بيرد' }, tok);
  assert.equal(failed.body.status, 'failed');

  const undo = await call('POST', `/api/driver/stops/${route.body.stops[1].id}/undo`, null, tok);
  assert.equal(undo.body.status, 'pending');

  const after = await call('GET', `/api/routes?driver_id=${d.body.id}&date=${date}`);
  assert.equal(after.body.summary.done, 1);
  assert.equal(after.body.summary.cod_collected, 250);

  // السواق ما يقدرش يشوف API الأوبريشن
  assert.equal((await call('GET', '/api/stops', null, tok)).status, 401);

  await new Promise((r) => setTimeout(r, 50));
  assert.ok(hooks.some((h) => h.event === 'stop.status_changed' && h.data.status === 'done'));
});

test('photo upload with multipart', async () => {
  const fd = new FormData();
  fd.append('customer_name', 'بصور');
  fd.append('lat', '30.1');
  fd.append('lng', '31.1');
  fd.append('photos', new Blob([Buffer.from([0xff, 0xd8, 0xff])], { type: 'image/jpeg' }), 'a.jpg');
  const res = await fetch(`${base}/api/stops`, { method: 'POST', headers: { 'X-API-Key': KEY }, body: fd });
  const body = await res.json();
  assert.equal(res.status, 201, JSON.stringify(body));
  assert.equal(body.photos.length, 1);
  const img = await fetch(base + body.photos[0]);
  assert.equal(img.status, 200);
});

test('languages: driver lang saved, errors translated by X-Lang', async () => {
  const d = await call('POST', '/api/drivers', { name: 'Ali', phone: '0555000111', pin: '4321', lang: 'ur' });
  assert.equal(d.body.lang, 'ur');
  const login = await fetch(`${base}/api/driver/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '0555000111', pin: '4321' }),
  }).then((r) => r.json());
  assert.equal(login.driver.lang, 'ur');

  const bad = (lang) => fetch(`${base}/api/driver/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Lang': lang }, body: JSON.stringify({ phone: '1', pin: '0' }),
  }).then((r) => r.json());
  assert.equal((await bad('en')).error, 'Wrong phone number or PIN');
  assert.equal((await bad('ur')).error, 'نمبر یا پن کوڈ غلط ہے');
  assert.equal((await bad('ar')).error, 'الرقم أو الكود غلط');
});
