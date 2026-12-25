'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { serve } = require('@hono/node-server');
const { openDb, fileStore } = require('../src/adapters/node');
const { createNodeHandler } = require('../src/node-app');

// TEST_BASE_URL=http://127.0.0.1:8787 TEST_KEY=... بيشغّل نفس الاختبارات على سيرفر شغال (مثلًا wrangler dev).
const EXTERNAL = process.env.TEST_BASE_URL;
const KEY = EXTERNAL ? process.env.TEST_KEY : 'test-key';
const RUN = Date.now().toString().slice(-7);
let server;
let base;
const hooks = [];
const geometryRequests = [];

test.before(async () => {
  if (EXTERNAL) { base = EXTERNAL.replace(/\/$/, ''); return; }
  const config = {
    adminApiKey: KEY,
    routing: 'straight',
    depot: null,
    countryCode: '20',
    timezone: 'Africa/Cairo',
    webhookUrl: 'http://hook.test/x',
    geoapifyRoutingKey: 'test-routing-key',
  };
  const fetchImpl = async (url, opts) => {
    if (url === config.webhookUrl) { hooks.push(JSON.parse(opts.body)); return new Response('ok'); }
    const request = new URL(url);
    if (request.hostname === 'api.geoapify.com' && request.pathname === '/v1/routing') {
      geometryRequests.push(request);
      const path = request.searchParams.get('waypoints').split('|');
      if (path.length === 2) return new Response(null, { status: 429 });
      const coordinates = path.slice(1).map((point, i) => {
        const [lat, lng] = point.split(',').map(Number);
        const [fromLat, fromLng] = path[i].split(',').map(Number);
        return [[fromLng, fromLat], [lng, fromLat], [lng, lat]];
      });
      return Response.json({ features: [{ geometry: { type: 'MultiLineString', coordinates } }] });
    }
    throw new Error('no network in tests');
  };
  const fetchHandler = createNodeHandler({
    db: openDb(':memory:'), files: fileStore(fs.mkdtempSync(path.join(os.tmpdir(), 'up-'))), config, fetchImpl,
  });
  await new Promise((r) => { server = serve({ fetch: fetchHandler, port: 0, hostname: '127.0.0.1' }, (info) => { base = `http://127.0.0.1:${info.port}`; r(); }); });
});
test.after(() => server?.close());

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

  const d = await call('POST', '/api/drivers', { name: 'أحمد', phone: `0100${RUN}`, pin: '1234' });
  assert.equal(d.status, 201);
  assert.equal(d.body.phone, `0100${RUN}`);

  const date = '2026-12-11';
  const pickup = await call('POST', '/api/stops', {
    type: 'pickup', customer_name: 'مورد', maps_url: 'استلام من المورد https://maps.google.com/?q=30.0,31.5 اليوم',
    driver_id: d.body.id, date, external_ref: `P-${RUN}`,
  });
  assert.equal(pickup.body.maps_url, 'https://maps.google.com/?q=30.0,31.5');
  assert.equal(pickup.status, 201, JSON.stringify(pickup.body));
  assert.equal(pickup.body.type, 'pickup');

  const bulk = await call('POST', '/api/stops/bulk', {
    stops: [
      { customer_name: 'عميل 1', phone: '01011111111', lat: 30.0, lng: 31.1, cod_amount: 250, pieces: 3, driver_phone: `0100${RUN}`, date },
      { customer_name: 'عميل 2', maps_url: 'https://www.google.com/maps/@30.0,31.3,15z', driver_id: d.body.id, date, depends_on_ref: `P-${RUN}` },
      { customer_name: 'بدون مكان', date },
    ],
  });
  assert.equal(bulk.status, 201);
  assert.equal(bulk.body.created.length, 2);
  assert.equal(bulk.body.errors.length, 1);
  assert.equal(bulk.body.errors[0].index, 2);
  assert.equal(bulk.body.created[1].depends_on, pickup.body.id);

  const start = { lat: 30, lng: 31 };
  const end = { lat: 30, lng: 31.7 };
  const plan = { driver_id: d.body.id, date, start };
  assert.equal((await call('POST', '/api/routes/optimize', plan)).status, 400);
  assert.equal((await call('POST', '/api/routes/optimize', { ...plan, end: { lat: '', lng: 181 } })).status, 400);
  const opt = await call('POST', '/api/routes/optimize', { ...plan, end });
  assert.equal(opt.status, 200);
  const names = opt.body.stops.map((s) => s.customer_name);
  // التسليم لعميل 2 لازم بعد الاستلام من المورد
  assert.ok(names.indexOf('مورد') < names.indexOf('عميل 2'), names.join(','));
  assert.equal(names[0], 'عميل 1');
  assert.equal(opt.body.summary.cod_expected, 250);
  assert.ok(opt.body.google_maps_url.startsWith('https://www.google.com/maps/dir/'));

  // تطبيق السواق
  assert.equal((await call('POST', '/api/driver/login', { phone: `0100${RUN}`, pin: '0000' }, '')).status, 401);
  const login = await call('POST', '/api/driver/login', { phone: `+20 100${RUN}`.replace('+20 ', '0'), pin: '1234' }, '');
  assert.equal(login.status, 200);
  const tok = login.body.token;

  const route = await call('GET', `/api/driver/route?date=${date}`, null, tok);
  assert.equal(route.body.stops.length, 3);
  assert.equal(route.body.stops[0].seq, 1);

  assert.deepEqual(route.body.start, start);
  assert.deepEqual(route.body.end, end);
  const mapLink = new URL(route.body.google_maps_url);
  assert.equal(mapLink.searchParams.get('origin'), '30,31');
  assert.equal(mapLink.searchParams.get('destination'), '30,31.7');
  const gps = await call('POST', '/api/driver/route/optimize', { lat: 30, lng: 31.01, date }, tok);
  assert.deepEqual(gps.body.start, { lat: 30, lng: 31.01 });
  assert.deepEqual(gps.body.end, end);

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

  if (EXTERNAL) return;
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(hooks.some((h) => h.event === 'stop.status_changed' && h.data.status === 'done'));
});

test('cash completion requires the exact amount due and leaves mismatches pending', async () => {
  const phone = `050${RUN}`;
  const driver = await call('POST', '/api/drivers', { name: 'Cash test', phone, pin: '1234' });
  const login = await call('POST', '/api/driver/login', { phone, pin: '1234' }, '');
  const createStop = async (cod_amount) => {
    const stop = await call('POST', '/api/stops', { customer_name: 'Test', driver_id: driver.body.id, lat: 25, lng: 55, cod_amount });
    assert.equal(stop.status, 201);
    return stop.body.id;
  };
  const finish = (id, body) => call('POST', `/api/driver/stops/${id}/done`, body, login.body.token);
  const id = await createStop(1750);
  for (const value of [undefined, null, '', '  ', false, [], -1, 'invalid']) {
    assert.equal((await finish(id, { collected_amount: value })).status, 400);
  }
  for (const amount of [0, 1700, 1800, 1749.99]) {
    const fd = new FormData();
    fd.append('collected_amount', amount);
    const rejected = await fetch(`${base}/api/driver/stops/${id}/done`, {
      method: 'POST', headers: { Authorization: `Bearer ${login.body.token}` }, body: fd,
    });
    assert.equal(rejected.status, 409);
    assert.match((await rejected.json()).error, /الاتصال بالمكتب/);
  }
  const pending = await call('GET', `/api/stops/${id}`);
  assert.equal(pending.body.status, 'pending');
  assert.equal(pending.body.collected_amount, null);
  assert.equal((await call('GET', `/api/stops/${id}/history`)).body.length, 0);
  assert.equal((await call('PATCH', `/api/stops/${id}`, { status: 'done' })).status, 409);
  const exact = await finish(id, { collected_amount: '١٬٧٥٠٫٠٠' });
  assert.equal(exact.status, 200);
  assert.equal(exact.body.collected_amount, 1750);
  assert.equal((await finish(await createStop(125.75), { collected_amount: 125.75 })).status, 200);
  const noCash = await finish(await createStop(0), {});
  assert.equal(noCash.body.status, 'done');
  assert.equal(noCash.body.collected_amount, 0);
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
  const d = await call('POST', '/api/drivers', { name: 'Ali', phone: `0555${RUN}`, pin: '4321', lang: 'ur' });
  assert.equal(d.body.lang, 'ur');
  const login = await fetch(`${base}/api/driver/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: `0555${RUN}`, pin: '4321' }),
  }).then((r) => r.json());
  assert.equal(login.driver.lang, 'ur');

  const bad = (lang) => fetch(`${base}/api/driver/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Lang': lang }, body: JSON.stringify({ phone: '1', pin: '0' }),
  }).then((r) => r.json());
  assert.equal((await bad('en')).error, 'Wrong phone number or PIN');
  assert.equal((await bad('ur')).error, 'نمبر یا پن کوڈ غلط ہے');
  assert.equal((await bad('ar')).error, 'الرقم أو الكود غلط');
});

test('uploads: only images, bad names rejected, JSON errors', async () => {
  const fd = new FormData();
  fd.append('customer_name', 'x');
  fd.append('lat', '30.1');
  fd.append('lng', '31.1');
  fd.append('photos', new Blob(['hello'], { type: 'text/plain' }), 'a.txt');
  const res = await fetch(`${base}/api/stops`, { method: 'POST', headers: { 'X-API-Key': KEY, 'X-Lang': 'en' }, body: fd });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'Only images are allowed');
  assert.equal((await fetch(`${base}/uploads/..%2fpackage.json`)).status, 404);
  assert.equal((await fetch(`${base}/uploads/1-000000000000.jpg`)).status, 404);
  const bad = await fetch(`${base}/api/drivers`, { method: 'POST', headers: { 'X-API-Key': KEY, 'Content-Type': 'application/json' }, body: '{nope' });
  assert.equal(bad.status, 400);
  assert.equal((await fetch(`${base}/api/nothing`, { headers: { 'X-API-Key': KEY } })).status, 404);
});

test('retries a partial import without duplicating stops and preserves Arabic amounts', async () => {
  const reference = `IMPORT-${RUN}`;
  const stops = [
    { customer_name: 'Arabic cash', external_ref: reference, lat: 25.2, lng: 55.3, cod_amount: '٣٢٠' },
    { customer_name: 'Persian cash', lat: 25.3, lng: 55.3, cod_amount: '۱٬۲۵۰٫۵۰ د.إ' },
    { customer_name: 'Bad amount', lat: 25.4, lng: 55.3, cod_amount: '3x20' },
  ];
  const [first, retry] = await Promise.all([1, 2].map(() => call('POST', '/api/stops/bulk', { stops })));
  const created = [...first.body.created, ...retry.body.created];
  assert.deepEqual(created.map(s => s.cod_amount).sort((a, b) => a - b), [320, 1250.50]);
  assert.equal(first.body.skipped.length + retry.body.skipped.length, 2);
  assert.equal(first.body.errors[0].index, 2);
  assert.equal(retry.body.errors[0].index, 2);
});

test('shows overdue stops and protects linked handoff, cash history and resubmitted confirmations', async () => {
  const phone = `052${RUN}`;
  const driver = await call('POST', '/api/drivers', { name: 'Workflow test', phone, pin: '1234' });
  const { body: { token } } = await call('POST', '/api/driver/login', { phone, pin: '1234' }, '');
  const { body: { today } } = await call('GET', '/api/me');
  const yesterday = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
  const fields = { driver_id: driver.body.id, date: yesterday, lat: 25.1, lng: 55.1 };
  const { body: pickup } = await call('POST', '/api/stops', { ...fields, type: 'pickup', customer_name: 'Pickup' });
  const { body: delivery } = await call('POST', '/api/stops', {
    ...fields, customer_name: 'Delivery', depends_on: pickup.id, cod_amount: 320,
  });
  const initial = await call('GET', '/api/driver/route', null, token);
  assert.ok(initial.body.stops.some(s => s.id === delivery.id && s.date === yesterday));
  const when = { driver_id: driver.body.id, date: today, include_overdue: true, start: { lat: 25, lng: 55 }, end: { lat: 25.2, lng: 55.2 } };
  const optimized = await call('POST', '/api/routes/optimize', when);
  assert.equal(optimized.status, 200);
  assert.deepEqual(optimized.body.stops.map(s => s.id), [pickup.id, delivery.id]);

  const finish = (id, body) => call('POST', `/api/driver/stops/${id}/done`, body, token);
  const receipt = { collected_amount: '٣٢٠', action_id: crypto.randomUUID() };
  assert.equal((await finish(delivery.id, receipt)).status, 409);
  assert.equal((await finish(pickup.id, {})).status, 200);
  const saved = await finish(delivery.id, receipt);
  assert.equal(saved.body.collected_amount, 320);
  assert.equal((await finish(delivery.id, receipt)).status, 200);
  assert.equal((await call('POST', `/api/driver/stops/${delivery.id}/undo`, {}, token)).status, 409);
  assert.equal((await call('POST', `/api/driver/stops/${pickup.id}/undo`, {}, token)).status, 409);
  assert.equal((await call('GET', '/api/driver/route', null, token)).body.summary.cod_collected, 320);

  const reset = await call('PATCH', `/api/stops/${delivery.id}`, { status: 'pending' });
  assert.equal(reset.body.status, 'pending');
  const replay = await finish(delivery.id, receipt);
  assert.equal(replay.body.status, 'pending');
  const history = await call('GET', `/api/stops/${delivery.id}/history`);
  assert.deepEqual(history.body.map(x => [x.before_status, x.after_status, x.before_cash, x.after_cash]),
    [['done', 'pending', 320, null], ['pending', 'done', null, 320]]);
  assert.equal((await call('DELETE', `/api/stops/${delivery.id}`)).status, 409);
  assert.equal((await call('DELETE', `/api/stops/${pickup.id}`)).status, 409);

  // حذف نهائي: لازم رقم الطلب الصح للتأكيد
  assert.equal((await call('DELETE', `/api/stops/${delivery.id}?force=1`)).status, 400);
  assert.equal((await call('DELETE', `/api/stops/${delivery.id}?force=1&confirm=${pickup.id}`)).status, 400);
  assert.equal((await call('DELETE', `/api/stops/${delivery.id}?force=1&confirm=${delivery.id}`)).status, 204);
  assert.deepEqual((await call('GET', `/api/stops/${delivery.id}/history`)).body, []);
  assert.equal((await call('GET', `/api/stops?date=${yesterday}`)).body.some(s => s.id === delivery.id), false);
  // الاستلام اتفك ربطه، فيتمسح عادي
  assert.equal((await call('DELETE', `/api/stops/${pickup.id}`)).status, 204);
});

test('map geometry follows the saved stops and returns to the depot after the final delivery', { skip: !!EXTERNAL }, async () => {
  const { body: driver } = await call('POST', '/api/drivers', { name: 'Map driver', phone: '01001200001', pin: '1234' });
  const date = '2026-12-11';
  const depot = { lat: 25.168, lng: 55.25 };
  const near = { lat: 25.17, lng: 55.255 };
  const far = { lat: 25.19, lng: 55.285 };
  const makeStop = (customer_name, point) => call('POST', '/api/stops', { ...point, customer_name, driver_id: driver.id, date });
  const nearStop = await makeStop('Near', near);
  const farStop = await makeStop('Far', far);
  await call('POST', '/api/routes/optimize', { driver_id: driver.id, date, start: depot, end: depot });
  await call('PUT', '/api/routes/order', { driver_id: driver.id, date, order: [nearStop.body.id, farStop.body.id] });

  const { body: { token } } = await call('POST', '/api/driver/login', { phone: driver.phone, pin: '1234' }, '');
  const driverQuery = '?date=' + date;
  const adminQuery = driverQuery + '&driver_id=' + driver.id;
  const routeUrl = '/api/driver/route' + driverQuery;
  const geometryUrl = '/api/driver/route/geometry' + driverQuery;
  const route = await call('GET', routeUrl, null, token);
  assert.equal(route.body.road_geometry_available, true);
  assert.deepEqual(route.body.map_path, [depot, near, far, depot]);
  assert.equal((await call('GET', geometryUrl, null, '')).status, 401);
  assert.equal((await call('GET', '/api/routes/geometry' + adminQuery, null, token)).status, 401);

  const before = geometryRequests.length;
  const geometry = await call('GET', geometryUrl, null, token);
  assert.equal(geometry.status, 200);
  assert.equal(geometry.body.waypoints, '25.168,55.25|25.17,55.255|25.19,55.285|25.168,55.25');
  assert.deepEqual(geometry.body.lines[0], [[25.168, 55.25], [25.168, 55.255], [25.17, 55.255]]);
  assert.equal(geometryRequests.at(-1).searchParams.get('mode'), 'drive');
  assert.equal(geometryRequests.at(-1).searchParams.get('apiKey'), 'test-routing-key');
  assert.deepEqual((await call('GET', '/api/routes/geometry' + adminQuery)).body, geometry.body);
  assert.equal(geometryRequests.length, before + 1);
  assert.ok(!JSON.stringify(geometry.body).includes('test-routing-key'));

  await call('POST', `/api/driver/stops/${nearStop.body.id}/done`, { collected_amount: 0 }, token);
  await call('POST', `/api/driver/stops/${farStop.body.id}/done`, { collected_amount: 0 }, token);
  const returned = await call('GET', routeUrl, null, token);
  assert.equal(returned.body.summary.pending, 0);
  assert.deepEqual(returned.body.map_path.at(-1), depot);
  assert.equal(returned.body.map_path.length, 2);
  assert.deepEqual((await call('GET', geometryUrl, null, token)).body.lines, null);
});

test('dispatch reports a blocked collection, records partial handovers once, and closes the alert after delivery', { skip: !!EXTERNAL }, async () => {
  const date = (await call('GET', '/api/me')).body.today;
  const driver = (await call('POST', '/api/drivers', { name: 'Cash Dispatch Test', phone: '01001200002', pin: '1234' })).body;
  const stop = (await call('POST', '/api/stops', {
    customer_name: 'Cash order', external_ref: 'CASH-1750', lat: 25.1, lng: 55.3, cod_amount: 1750, date, driver_id: driver.id,
  })).body;
  const { token } = (await call('POST', '/api/driver/login', { phone: driver.phone, pin: '1234' }, '')).body;
  const alerts = '/api/dispatch/cash-alerts';
  const alert = `/api/driver/stops/${stop.id}/cash-alert`;
  const done = `/api/driver/stops/${stop.id}/done`;
  const report = '/api/dispatch/cash-report?date=' + date;
  assert.equal((await call('POST', alert, { entered_amount: 1700 }, '')).status, 401);
  assert.equal((await call('GET', alerts, null, token)).status, 401);
  assert.equal((await call('POST', alert, { entered_amount: 1750 }, token)).status, 409);
  assert.equal((await call('POST', alert, { entered_amount: 1700 }, token)).status, 204);
  assert.equal((await call('POST', alert, { entered_amount: 1700 }, token)).status, 204);
  const open = (await call('GET', alerts)).body.filter(row => row.stop_id === stop.id);
  assert.equal(open.length, 1);
  assert.equal(open[0].external_ref, 'CASH-1750');
  assert.equal(open[0].expected_cents - open[0].entered_cents, 5000);
  assert.equal((await call('POST', done, { collected_amount: 1700 }, token)).status, 409);
  assert.equal((await call('GET', `/api/stops/${stop.id}`)).body.status, 'pending');

  const makeHandover = amount => ({ amount, driver_id: driver.id, id: crypto.randomUUID(), received_by: 'Office cashier' });
  const pay = '/api/dispatch/handovers';
  assert.equal((await call('POST', pay, makeHandover(1))).status, 409);
  assert.equal((await call('POST', done, { collected_amount: 1750 }, token)).status, 200);
  assert.ok(!(await call('GET', alerts)).body.some(row => row.id === open[0].id));

  const first = makeHandover(1200);
  assert.equal((await call('POST', pay, first, token)).status, 401);
  const attempts = await Promise.all([call('POST', pay, first), call('POST', pay, first)]);
  assert.deepEqual(attempts.map(item => item.status).sort(), [200, 201]);
  const remainder = await Promise.all([call('POST', pay, makeHandover(550)), call('POST', pay, makeHandover(550))]);
  assert.deepEqual(remainder.map(item => item.status).sort(), [201, 409]);

  const { status, body } = await call('GET', report);
  assert.equal(status, 200, JSON.stringify(body));
  const row = body.drivers.find(item => item.driver_id === driver.id);
  assert.deepEqual([row.collected_cents, row.handed_cents, row.balance_cents], [175000, 175000, 0]);
  assert.equal(body.handovers.filter(item => item.driver_id === driver.id && item.received_by === first.received_by).length, 2);
});

test('dispatch saves warehouse choices, validates live order snapshots and reopens a failed stop for a new date', { skip: !!EXTERNAL }, async () => {
  const date = (await call('GET', '/api/me')).body.today;
  const settings = '/api/dispatch/settings';
  assert.equal((await call('PUT', '/api/dispatch/office-phone', { phone: 'invalid' })).status, 400);
  const phone = '+971 4 000 0000';
  const normalized = '+97140000000';
  assert.equal((await call('PUT', '/api/dispatch/office-phone', { phone })).body.office_phone, normalized);
  const warehouse = { name: 'Dubai test warehouse', lat: 25.2, lng: 55.3 };
  const saved = await call('POST', '/api/dispatch/warehouses', warehouse);
  assert.equal(saved.status, 201);
  assert.equal((await call('POST', '/api/dispatch/warehouses', warehouse)).status, 409);
  assert.deepEqual((await call('GET', settings)).body.warehouses, [saved.body]);

  const driver = (await call('POST', '/api/drivers', { name: 'Manual Route Test', phone: '01001200003', pin: '1234' })).body;
  const d = (await call('POST', '/api/driver/login', { phone: driver.phone, pin: '1234' }, '')).body;
  assert.equal((await call('GET', '/api/driver/route', null, d.token)).body.office_phone, normalized);
  const add = async fields => {
    const res = await call('POST', '/api/stops', {
      lat: 25.2, lng: 55.3, driver_id: driver.id, date, ...fields,
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.id;
  };
  const yesterday = new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10);
  const pickup = await add({ customer_name: 'Overdue pickup', type: 'pickup', date: yesterday });
  const delivery = await add({ customer_name: 'Linked delivery', depends_on: pickup });
  const independent = await add({ customer_name: 'Independent delivery' });
  const original = [pickup, delivery, independent];
  const orderUrl = '/api/routes/order';
  const plan = { date, driver_id: driver.id, previous_order: original, include_overdue: true };
  assert.equal((await call('PUT', orderUrl, { ...plan, order: [delivery, pickup, independent] })).status, 409);
  const order = [independent, pickup, delivery];
  const reordered = await call('PUT', orderUrl, { ...plan, order });
  assert.equal(reordered.status, 200, JSON.stringify(reordered.body));
  assert.deepEqual(reordered.body.stops.map(stop => stop.id), order);
  assert.deepEqual(reordered.body.stops.map(stop => stop.seq), [1, 2, 3]);
  assert.equal((await call('PUT', orderUrl, { ...plan, order: original })).status, 409);

  await call('POST', `/api/driver/stops/${independent}/failed`, { reason: 'wrong_address' }, d.token);
  const tomorrow = new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10);
  const retry = `/api/stops/${independent}/reschedule`;
  const change = { date: tomorrow, previous_date: date, previous_status: 'failed' };
  const rescheduled = await call('POST', retry, change);
  assert.equal(rescheduled.status, 200);
  assert.equal(rescheduled.body.status, 'pending');
  assert.equal(rescheduled.body.date, tomorrow);
  assert.equal(rescheduled.body.fail_reason, null);
  assert.equal(rescheduled.body.seq, null);
  assert.equal((await call('POST', retry, change)).status, 409);
  await call('DELETE', `/api/dispatch/warehouses/${saved.body.id}`);
  assert.deepEqual((await call('GET', settings)).body.warehouses, []);
});

test('live locations are private, expire on stop and reject superseded sharing sessions', { skip: !!EXTERNAL }, async () => {
  const addDriver = async (name, phone) => {
    const created = await call('POST', '/api/drivers', { name, phone, pin: '1234' });
    const login = await call('POST', '/api/driver/login', { phone, pin: '1234' }, '');
    return { id: created.body.id, token: login.body.token };
  };
  const driver = await addDriver('Location test A', '01001200004');
  const other = await addDriver('Location test B', '01001200005');
  const adminUrl = '/api/dispatch/locations';
  const tracking = '/api/driver/tracking';
  const trackingId = crypto.randomUUID();
  const start = { tracking_id: trackingId };
  const point = { ...start, lat: 25.2, lng: 55.27, age_ms: 1000, accuracy: 7 };
  assert.equal((await call('GET', adminUrl, null, driver.token)).status, 401);
  assert.equal((await call('POST', tracking + '/start', start, '')).status, 401);
  assert.equal((await call('POST', tracking + '/start', start, driver.token)).status, 204);
  assert.equal((await call('POST', tracking + '/location', point, other.token)).status, 409);
  assert.equal((await call('POST', tracking + '/location', { ...point, lat: 250 }, driver.token)).status, 400);
  assert.equal((await call('POST', tracking + '/location', { ...point, age_ms: 65000 }, driver.token)).status, 400);
  assert.equal((await call('POST', tracking + '/location', point, driver.token)).status, 204);
  assert.equal((await call('POST', tracking + '/location', { ...point, lat: 27, age_ms: 59000 }, driver.token)).status, 204);
  const snapshot = (await call('GET', adminUrl)).body;
  const row = snapshot.drivers.find(item => item.driver_id === driver.id);
  assert.deepEqual([row.lat, row.lng, row.accuracy, row.stopped_at], [25.2, 55.27, 7, null]);
  assert.ok(snapshot.now - row.sampled_at >= 1000);
  assert.equal(row.current_fix, 1);
  assert.ok(!JSON.stringify(snapshot).includes(trackingId));

  const next = { tracking_id: crypto.randomUUID() };
  assert.equal((await call('POST', tracking + '/start', next, driver.token)).status, 204);
  assert.equal((await call('POST', tracking + '/start', start, driver.token)).status, 409);
  assert.equal((await call('POST', tracking + '/location', point, driver.token)).status, 409);
  await call('POST', tracking + '/stop', start, driver.token);
  assert.equal((await call('POST', tracking + '/location', { ...point, ...next }, driver.token)).status, 204);
  assert.equal((await call('POST', tracking + '/stop', next, driver.token)).status, 204);
  assert.equal((await call('POST', tracking + '/location', { ...point, ...next }, driver.token)).status, 409);
  assert.ok((await call('GET', adminUrl)).body.drivers.find(item => item.driver_id === driver.id).stopped_at);
});

test('real-data checks: phone spellings, PIN lockout, dates, links, future orders and settled cash', { skip: !!EXTERNAL }, async () => {
  const phone = `+20 11${RUN.slice(-8).padStart(8, '0')}`;
  const local = `011${RUN.slice(-8).padStart(8, '0')}`;
  const driver = (await call('POST', '/api/drivers', { name: 'Real data', phone, pin: '2468' })).body;
  assert.equal((await call('POST', '/api/drivers', { name: 'Copy', phone: local, pin: '1357' })).status, 409);

  const login = (body) => fetch(base + '/api/driver/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const arabic = local.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
  const ok = await login({ phone: arabic, pin: '٢٤٦٨' });
  assert.equal(ok.status, 200);
  const token = (await ok.json()).token;
  for (let i = 0; i < 5; i++) assert.equal((await login({ phone: local, pin: '0000' })).status, 401);
  assert.equal((await login({ phone, pin: '2468' })).status, 429);

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
  const later = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(Date.now() + 3 * 86400000));
  const base_ = { customer_name: 'Real', lat: 30.05, lng: 31.24, driver_id: driver.id };
  assert.equal((await call('POST', '/api/stops', { ...base_, date: '2026-02-30' })).status, 400);
  assert.equal((await call('POST', '/api/stops', { ...base_, pieces: '3abc' })).status, 400);

  const pickupLater = (await call('POST', '/api/stops', { ...base_, type: 'pickup', date: later })).body;
  assert.equal((await call('POST', '/api/stops', { ...base_, date: today, depends_on: pickupLater.id })).status, 400);
  const a = (await call('POST', '/api/stops', { ...base_, type: 'pickup', date: today })).body;
  const b = (await call('POST', '/api/stops', { ...base_, date: today, depends_on: a.id })).body;
  assert.equal((await call('PATCH', `/api/stops/${b.id}`, { depends_on: b.id })).status, 400);
  assert.equal((await call('PATCH', `/api/stops/${a.id}`, { depends_on: b.id })).status, 400);

  const form = new FormData();
  const done = await fetch(`${base}/api/driver/stops/${pickupLater.id}/done`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  assert.equal(done.status, 409);

  const cash = (await call('POST', '/api/stops', { ...base_, date: today, cod_amount: 300 })).body;
  const paid = new FormData(); paid.append('collected_amount', '300');
  assert.equal((await fetch(`${base}/api/driver/stops/${cash.id}/done`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: paid })).status, 200);
  assert.equal((await call('PATCH', `/api/stops/${cash.id}`, { cod_amount: 10 })).status, 409);
  assert.equal((await call('DELETE', `/api/drivers/${driver.id}`)).status, 409);

  const inv = `INV-${RUN}`;
  assert.equal((await call('POST', '/api/stops', { ...base_, date: today, external_ref: inv })).status, 201);
  assert.equal((await call('POST', '/api/stops', { ...base_, date: later, external_ref: inv })).status, 409);
  assert.equal((await call('POST', '/api/stops', { ...base_, type: 'pickup', date: today, external_ref: inv })).status, 201);
  const other = (await call('POST', '/api/stops', { ...base_, date: today, external_ref: `${inv}-B` })).body;
  assert.equal((await call('PATCH', `/api/stops/${other.id}`, { external_ref: inv })).status, 409);
});
