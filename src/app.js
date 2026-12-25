'use strict';
/**
 * الـ API كله (Hono). نفس الكود بيشتغل على Node (src/server.js) وعلى Cloudflare Workers (src/worker.js).
 * db: get/all/run/batch (async)، files: put/get للصور.
 */
const { Hono } = require('hono');
const { mapInput, resolveMapsLink } = require('./lib/maps-link');
const { parseMoney } = require('./lib/money');
const { optimizeRoute } = require('./lib/optimize');
const { cashReport, insertHandover } = require('./lib/dispatch');
const { routeMapPath, createRoadGeometryLookup } = require('./lib/route-geometry');
const { LANGS, translate, requestLang } = require('./messages');

const STOP_TYPES = ['delivery', 'pickup'];
const STATUSES = ['pending', 'done', 'failed'];
const MAX_FILE = 10 * 1024 * 1024;
const UPLOAD_NAME = /^\d+-[0-9a-f]{12}\.(jpe?g|png|webp|heic|gif)$/;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Arabic-Indic and Persian digits count too: drivers' phones often type them.
const digits = (s) => String(s ?? '').replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15)).replace(/\D/g, '');

function todayIn(tz, now = new Date()) {
  // YYYY-MM-DD بتوقيت المنطقة
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function randomHex(bytes) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** مقارنة نصين بوقت ثابت (عشان محدش يخمّن المفتاح من سرعة الرد). */
function safeEqual(a, b) {
  const x = new TextEncoder().encode(String(a));
  const y = new TextEncoder().encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** بيقرا الطلب: JSON أو فورم فيه صور. */
async function readInput(c) {
  const ct = (c.req.header('content-type') || '').toLowerCase();
  if (ct.includes('multipart/form-data') || ct.includes('application/x-www-form-urlencoded')) {
    let fd;
    try { fd = await c.req.formData(); } catch { throw new HttpError(400, 'مشكلة في رفع الصور: bad form data'); }
    const body = {};
    const files = {};
    for (const [k, v] of fd.entries()) {
      if (typeof v === 'string') body[k] = v;
      else if (v && v.size) (files[k] ||= []).push(v);
    }
    return { body, files };
  }
  const text = await c.req.text();
  if (!text.trim()) return { body: {}, files: {} };
  try {
    const body = JSON.parse(text);
    return { body: body && typeof body === 'object' ? body : {}, files: {} };
  } catch { throw new HttpError(400, 'JSON غلط'); }
}

function createApp({ db, files, config, fetchImpl = (...a) => fetch(...a) }) {
  const app = new Hono();
  const timezone = config.timezone || 'Asia/Dubai';
  const today = () => todayIn(timezone);
  const roadGeometry = createRoadGeometryLookup(config.geoapifyRoutingKey, fetchImpl);

  // ---------------- helpers ----------------
  const driverById = (id) => db.get('SELECT * FROM drivers WHERE id = ?', id);
  // One phone, many spellings: 050..., +971 50..., 00971 50... all mean the same driver.
  function phoneKey(raw) {
    let d = digits(raw);
    if (d.startsWith('00')) d = d.slice(2);
    const cc = config.countryCode;
    if (cc && d.startsWith(cc) && d.length > cc.length + 6) d = '0' + d.slice(cc.length);
    return d;
  }
  const driverByPhone = (raw) => {
    const key = phoneKey(raw);
    if (!key) return null;
    const variants = [...new Set([key, digits(raw), config.countryCode + key.replace(/^0/, ''), key.replace(/^0/, '')])];
    return db.get(`SELECT * FROM drivers WHERE phone IN (${variants.map(() => '?').join(',')}) ORDER BY id LIMIT 1`, ...variants);
  };
  const officePhone = async () => (await db.get("SELECT value FROM dispatch_settings WHERE key = 'office_phone'"))?.value || '';
  const stopById = (id) => db.get('SELECT * FROM stops WHERE id = ?', id);

  function serializeStop(s) {
    if (!s) return s;
    return {
      ...s,
      photos: JSON.parse(s.photos || '[]'),
      has_cod: s.cod_amount > 0,
      nav_url: `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}&travelmode=driving`,
    };
  }

  /** شغل في الخلفية بعد ما الرد يتبعت (Cloudflare محتاج waitUntil). */
  function background(c, promise) {
    const safe = promise.catch((e) => console.warn(`[background] ${e.message}`));
    try { c.executionCtx.waitUntil(safe); } catch { /* Node */ }
  }

  function notify(c, event, data) {
    if (!config.webhookUrl) return;
    background(c, fetchImpl(config.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event, at: new Date().toISOString(), data }),
    }));
  }

  async function saveFiles(list = [], max = 10) {
    if (list.length > max) throw new HttpError(400, 'مشكلة في رفع الصور: Too many files');
    for (const f of list) {
      if (!String(f.type || '').startsWith('image/')) throw new HttpError(400, 'مسموح بالصور بس');
      if (f.size > MAX_FILE) throw new HttpError(400, 'مشكلة في رفع الصور: File too large');
    }
    const urls = [];
    for (const f of list) {
      const ext = (String(f.name || '').toLowerCase().match(/\.(jpe?g|png|webp|heic|gif)$/) || ['.jpg'])[0];
      const name = `${Date.now()}-${randomHex(6)}${ext}`;
      await files.put(name, await f.arrayBuffer(), f.type);
      urls.push(`/uploads/${name}`);
    }
    return urls;
  }

  async function resolveDriverId(input) {
    if (input.driver_id !== undefined && input.driver_id !== null && input.driver_id !== '') {
      const d = await driverById(Number(input.driver_id));
      if (!d) throw new HttpError(400, 'السواق مش موجود');
      return d.id;
    }
    if (input.driver_phone) {
      const d = await driverByPhone(digits(input.driver_phone));
      if (!d) throw new HttpError(400, 'مفيش سواق بالرقم ده');
      return d.id;
    }
    return input.driver_id === null || input.driver_id === '' ? null : undefined;
  }

  async function resolveLocation(input) {
    const lat = input.lat !== undefined && input.lat !== '' && input.lat !== null ? Number(input.lat) : NaN;
    const lng = input.lng !== undefined && input.lng !== '' && input.lng !== null ? Number(input.lng) : NaN;
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
    if (input.maps_url) {
      try {
        const r = await resolveMapsLink(input.maps_url, { fetchImpl, googleApiKey: config.googleMapsApiKey });
        return { lat: r.lat, lng: r.lng };
      } catch (e) {
        throw new HttpError(400, e.message);
      }
    }
    return null;
  }

  async function buildStopFields(input, { partial = false } = {}) {
    const f = {};
    if (!partial || input.type !== undefined) {
      const type = input.type ?? 'delivery';
      if (!STOP_TYPES.includes(type)) throw new HttpError(400, 'النوع لازم يكون delivery (تسليم) أو pickup (استلام)');
      f.type = type;
    }
    if (!partial || input.customer_name !== undefined) {
      const name = String(input.customer_name ?? '').trim();
      if (!name) throw new HttpError(400, 'اسم العميل مطلوب');
      f.customer_name = name;
    }
    for (const k of ['phone', 'address', 'notes', 'external_ref']) {
      if (input[k] !== undefined) f[k] = input[k] === null ? null : String(input[k]).trim();
    }
    if (input.maps_url !== undefined) f.maps_url = input.maps_url === null ? null : mapInput(input.maps_url);
    if (input.cod_amount !== undefined) {
      const v = input.cod_amount == null || input.cod_amount === '' ? 0 : parseMoney(input.cod_amount);
      if (!Number.isFinite(v) || v < 0) throw new HttpError(400, 'مبلغ التحصيل غلط');
      f.cod_amount = v;
    } else if (!partial) f.cod_amount = 0;
    if (input.pieces !== undefined) {
      const raw = String(input.pieces ?? '').trim();
      const v = /^[0-9٠-٩۰-۹]{1,5}$/.test(raw) ? Number(digits(raw)) : NaN;
      if (!Number.isInteger(v) || v < 0) throw new HttpError(400, 'عدد القطع غلط');
      f.pieces = v;
    } else if (!partial) f.pieces = 1;
    if (input.date !== undefined || !partial) {
      f.date = dispatchDate(input.date || today());
    }
    const driverId = await resolveDriverId(input);
    if (driverId !== undefined) f.driver_id = driverId;

    if (input.depends_on !== undefined || input.depends_on_ref !== undefined) {
      let dep = input.depends_on ? Number(input.depends_on) : null;
      if (!dep && input.depends_on_ref) {
        dep = (await db.get('SELECT id FROM stops WHERE external_ref = ? ORDER BY id DESC LIMIT 1', String(input.depends_on_ref)))?.id ?? null;
      }
      if (dep && !(await stopById(dep))) throw new HttpError(400, 'الطلب المرتبط (depends_on) مش موجود');
      f.depends_on = dep;
    }

    const locationChanged = input.lat !== undefined || input.lng !== undefined || input.maps_url !== undefined;
    if (!partial || locationChanged) {
      const loc = await resolveLocation(input);
      if (!loc) {
        if (!partial) throw new HttpError(400, 'لازم لينك جوجل ماب أو lat/lng');
      } else Object.assign(f, loc);
    }
    if (Array.isArray(input.photos)) f.photos = JSON.stringify(input.photos.map(String));
    return f;
  }

  // A linked pickup must exist, come no later than the delivery, and never loop back.
  async function checkDependency(id, depId, date) {
    if (!depId) return;
    if (id && depId === id) throw new HttpError(400, 'الطلب مينفعش يتربط بنفسه');
    const dep = await stopById(depId);
    if (dep && date && dep.date > date) throw new HttpError(400, 'الاستلام المرتبط تاريخه بعد الطلب ده، فالسواق مش هيقدر يكمّله');
    let cursor = dep;
    for (let i = 0; cursor && i < 50; i++) {
      if (id && cursor.depends_on === id) throw new HttpError(400, 'الربط ده بيعمل حلقة بين الطلبات');
      cursor = cursor.depends_on ? await stopById(cursor.depends_on) : null;
    }
  }

  // An invoice number belongs to one delivery only. Pickups usually have none, so they are not checked.
  const invoiceTaken = (ref, exceptId = 0) => ref
    ? db.get("SELECT id FROM stops WHERE type = 'delivery' AND external_ref = ? AND id != ? LIMIT 1", ref, exceptId)
    : null;

  async function insertStop(f, skipDuplicate = false) {
    await checkDependency(null, f.depends_on, f.date);
    if ((f.type || 'delivery') === 'delivery' && await invoiceTaken(f.external_ref)) {
      if (skipDuplicate) return null;
      throw new HttpError(409, 'رقم الفاتورة ده متسجل على طلب تسليم تاني');
    }
    const cols = Object.keys(f);
    const args = cols.map((k) => f[k]);
    const values = args.map(() => '?').join(',');
    const prefix = `INSERT INTO stops (${cols.join(',')})`;
    if (!skipDuplicate) {
      const r = await db.run(`${prefix} VALUES (${values})`, ...args);
      return stopById(r.lastId);
    }
    // Scope explicit references by date and stop type. Compare the actual order fields when no reference was provided.
    const identity = f.external_ref
      ? { external_ref: f.external_ref }
      : { customer_name: f.customer_name, phone: f.phone || '', maps_url: f.maps_url || '', lat: f.lat,
        lng: f.lng, cod_amount: f.cod_amount, pieces: f.pieces, notes: f.notes || '' };
    const fields = Object.entries(identity);
    const predicate = fields.map(([k, v]) => typeof v === 'string' ? `COALESCE(${k}, '') = ?` : `${k} = ?`).join(' AND ');
    const r = await db.run(`${prefix} SELECT ${values}
      WHERE NOT EXISTS (SELECT 1 FROM stops WHERE date = ? AND type = ? AND ${predicate})`,
    ...args, f.date, f.type, ...fields.map(([, v]) => v));
    return r.changes ? stopById(r.lastId) : null;
  }

  async function updateStop(id, f) {
    const cols = Object.keys(f);
    if (cols.length) {
      await db.run(
        `UPDATE stops SET ${cols.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`,
        ...cols.map((k) => f[k]), id,
      );
    }
    return stopById(id);
  }

  async function routeStops(driverId, date, includeOverdue = false) {
    const since = includeOverdue ? new Date(Date.parse(date + 'T00:00:00Z') - 86400000).toISOString() : null;
    const rows = includeOverdue
      ? await db.all(`SELECT * FROM stops WHERE driver_id = ? AND
          (date = ? OR (date < ? AND (status = 'pending' OR completed_at >= ?)))
          ORDER BY seq IS NULL, seq, id`, driverId, date, date, since)
      : await db.all('SELECT * FROM stops WHERE driver_id = ? AND date = ? ORDER BY seq IS NULL, seq, id', driverId, date);
    return rows.filter(s => s.date === date || s.status === 'pending' ||
      (s.completed_at && todayIn(timezone, new Date(s.completed_at)) === date)).map(serializeStop);
  }

  function summary(stops) {
    const s = { total: stops.length, pending: 0, done: 0, failed: 0, deliveries: 0, pickups: 0, pieces: 0, cod_expected: 0, cod_collected: 0 };
    for (const x of stops) {
      s[x.status]++;
      s[x.type === 'pickup' ? 'pickups' : 'deliveries']++;
      s.pieces += x.pieces;
      s.cod_expected += x.cod_amount;
      s.cod_collected += x.collected_amount || 0;
    }
    return s;
  }

  function googleRouteUrls(stops, start, end) {
    const pending = stops.filter((s) => s.status === 'pending');
    if (end) pending.push(end);
    const coord = (p) => `${p.lat},${p.lng}`;
    const urls = [];
    let origin = start;
    // Mobile Google Maps URLs support three intermediate waypoints per link.
    for (let i = 0; i < pending.length; i += 4) {
      const legs = pending.slice(i, i + 4);
      const last = legs.pop();
      const params = new URLSearchParams({ api: '1', destination: coord(last), travelmode: 'driving' });
      if (origin) params.set('origin', coord(origin));
      if (legs.length) params.set('waypoints', legs.map(coord).join('|'));
      urls.push('https://www.google.com/maps/dir/?' + params);
      origin = last;
    }
    return urls;
  }

  async function routePoints(driverId, date) {
    const row = await db.get('SELECT * FROM route_points WHERE driver_id = ? AND date = ?', driverId, date);
    return row ? { start: { lat: row.start_lat, lng: row.start_lng }, end: { lat: row.end_lat, lng: row.end_lng } }
      : { start: config.depot || null, end: null };
  }

  async function routePayload(driverId, date, includeOverdue = false) {
    const stops = await routeStops(driverId, date, includeOverdue);
    const d = await driverById(driverId);
    const { start, end } = await routePoints(driverId, date);
    const links = googleRouteUrls(stops, start, end);
    return {
      driver: d ? { id: d.id, name: d.name, phone: d.phone } : null,
      date, start, end,
      map_path: routeMapPath(stops, start, end),
      road_geometry_available: !!config.geoapifyRoutingKey,
      summary: summary(stops),
      google_maps_url: links[0] || null, google_maps_urls: links,
      stops,
    };
  }

  async function routeGeometry(c, driverId, date, includeOverdue) {
    const { start, end } = await routePoints(driverId, date);
    const stops = await routeStops(driverId, date, includeOverdue);
    return c.json(await roadGeometry(routeMapPath(stops, start, end)), 200, { 'Cache-Control': 'private, no-store' });
  }

  function dispatchDate(value) {
    const date = value || today();
    const parsed = new Date(date + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
      throw new HttpError(400, 'التاريخ لازم يكون YYYY-MM-DD');
    }
    return date;
  }

  function routePoint(value) {
    const valid = (n, limit) => (typeof n === 'number' || (typeof n === 'string' && n.trim() !== '')) &&
      Number.isFinite(Number(n)) && Math.abs(Number(n)) <= limit;
    if (!valid(value?.lat, 90) || !valid(value?.lng, 180)) throw new HttpError(400, 'حدّد نقطة البداية ونقطة النهاية للمسار');
    return { lat: Number(value.lat), lng: Number(value.lng) };
  }

  async function optimizeFor(driverId, date, from, to, includeOverdue = false) {
    const saved = await routePoints(driverId, date);
    const start = routePoint(from === undefined ? saved.start : from);
    const end = routePoint(to === undefined ? saved.end : to);
    const all = await routeStops(driverId, date, includeOverdue);
    const finished = all
      .filter((s) => s.status !== 'pending')
      .sort((a, b) => String(a.completed_at).localeCompare(String(b.completed_at)));
    const pending = all.filter((s) => s.status === 'pending');
    const result = await optimizeRoute(pending, start, { end,
      routing: config.routing, osrmUrl: config.osrmUrl, fetchImpl,
    });
    let n = 1;
    const updates = [];
    for (const s of finished) updates.push(['UPDATE stops SET seq = ? WHERE id = ? AND driver_id = ? AND date = ?', [n++, s.id, driverId, s.date]]);
    const byId = new Map(pending.map(s => [s.id, s]));
    for (const id of result.order) {
      updates.push(["UPDATE stops SET seq = ? WHERE id = ? AND driver_id = ? AND date = ? AND status = 'pending'",
        [n++, id, driverId, byId.get(id).date]]);
    }
    updates.push([`INSERT INTO route_points (driver_id,date,start_lat,start_lng,end_lat,end_lng) VALUES (?,?,?,?,?,?)
      ON CONFLICT(driver_id,date) DO UPDATE SET start_lat=excluded.start_lat, start_lng=excluded.start_lng,
      end_lat=excluded.end_lat, end_lng=excluded.end_lng`, [driverId, date, start.lat, start.lng, end.lat, end.lng]]);
    await db.batch(updates);
    return { ...(await routePayload(driverId, date, includeOverdue)), optimization: { source: result.source, cost: result.cost, unit: result.unit } };
  }

  const bearer = (c) => (c.req.header('authorization') || '').replace(/^Bearer\s+/i, '');

  // ---------------- auth ----------------
  async function requireAdmin(c, next) {
    const key = c.req.header('x-api-key') || bearer(c);
    if (!key || !config.adminApiKey || !safeEqual(key, config.adminApiKey)) throw new HttpError(401, 'مفتاح API غلط');
    await next();
  }

  async function requireDriver(c, next) {
    const token = bearer(c);
    const s = token ? await db.get('SELECT * FROM sessions WHERE token = ?', token) : null;
    const d = s ? await driverById(s.driver_id) : null;
    if (!d || !d.active) throw new HttpError(401, 'سجّل دخول تاني');
    c.set('driver', d);
    await next();
  }

  async function driverStop(c) {
    const s = await stopById(Number(c.req.param('id')));
    if (!s || s.driver_id !== c.get('driver').id) throw new HttpError(404, 'الطلب مش موجود');
    return s;
  }

  // ---------------- public ----------------
  app.get('/api/health', async (c) => {
    await db.get('SELECT 1 FROM stop_history LIMIT 1');
    return c.json({ ok: true });
  });

  app.get('/uploads/:name', async (c) => {
    const name = c.req.param('name');
    const f = UPLOAD_NAME.test(name) ? await files.get(name) : null;
    if (!f) return c.text('Not found', 404);
    return new Response(f.body, {
      headers: { 'Content-Type': f.contentType, 'Cache-Control': 'private, max-age=604800', 'X-Content-Type-Options': 'nosniff' },
    });
  });

  // ---------------- driver app ----------------
  const drv = new Hono();

  drv.post('/login', async (c) => {
    const { body } = await readInput(c);
    const key = phoneKey(body.phone);
    const since = Date.now() - 15 * 60 * 1000;
    const tries = await db.get('SELECT COUNT(*) AS n FROM login_failures WHERE phone = ? AND at > ?', key, since);
    if ((tries?.n || 0) >= 5) throw new HttpError(429, 'محاولات غلط كتير. استنى ربع ساعة أو كلّم المكتب');
    const d = await driverByPhone(body.phone);
    if (!d || !d.active || !safeEqual(d.pin, digits(body.pin))) {
      await db.run('INSERT INTO login_failures (phone, at) VALUES (?, ?)', key, Date.now());
      await db.run('DELETE FROM login_failures WHERE at < ?', Date.now() - 86400000);
      throw new HttpError(401, 'الرقم أو الكود غلط');
    }
    await db.run('DELETE FROM login_failures WHERE phone = ?', key);
    const token = randomHex(24);
    await db.run('INSERT INTO sessions (token, driver_id) VALUES (?, ?)', token, d.id);
    return c.json({ token, driver: { id: d.id, name: d.name, phone: d.phone, lang: d.lang }, country_code: config.countryCode, currency: config.currency });
  });

  drv.use('*', requireDriver);

  function trackingId(body) {
    const id = body.tracking_id;
    if (typeof id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) {
      throw new HttpError(400, 'رقم العملية غلط');
    }
    return id;
  }

  drv.post('/tracking/start', async (c) => {
    const { body } = await readInput(c);
    const id = trackingId(body);
    const driver = c.get('driver').id;
    await db.run('INSERT OR IGNORE INTO driver_tracking_starts (id, driver_id, started_at) VALUES (?, ?, ?)', id, driver, Date.now());
    const row = await db.get('SELECT tracking_id, stopped_at FROM driver_tracking WHERE driver_id = ?', driver);
    if (row?.tracking_id !== id || row.stopped_at !== null) throw new HttpError(409, 'مشاركة الموقع انتهت');
    return c.body(null, 204);
  });

  drv.post('/tracking/location', async (c) => {
    const { body } = await readInput(c);
    const id = trackingId(body);
    const driver = c.get('driver').id;
    const { lat, lng } = body;
    const accuracy = body.accuracy ?? null;
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180 ||
        (accuracy !== null && (!Number.isFinite(accuracy) || accuracy < 0)) ||
        !Number.isSafeInteger(body.age_ms) || body.age_ms < 0 || body.age_ms > 60000) {
      throw new HttpError(400, 'بيانات الموقع غير صالحة');
    }
    const now = Date.now();
    const sampled = now - body.age_ms;
    const updated = await db.run(`UPDATE driver_tracking SET lat=?, lng=?, accuracy=?, sampled_at=?, sample_tracking_id=?
      WHERE driver_id=? AND tracking_id=? AND stopped_at IS NULL AND
        (sample_tracking_id IS NOT tracking_id OR sampled_at < ?)`,
    lat, lng, accuracy, sampled, id, driver, id, sampled);
    if (!updated.changes) {
      const row = await db.get('SELECT tracking_id, stopped_at FROM driver_tracking WHERE driver_id = ?', driver);
      if (row?.tracking_id !== id || row.stopped_at !== null) throw new HttpError(409, 'مشاركة الموقع انتهت');
    }
    return c.body(null, 204);
  });

  drv.post('/tracking/stop', async (c) => {
    const { body } = await readInput(c);
    await db.run(`UPDATE driver_tracking SET stopped_at = ?
      WHERE driver_id = ? AND tracking_id = ? AND stopped_at IS NULL`, Date.now(), c.get('driver').id, trackingId(body));
    return c.body(null, 204);
  });

  drv.get('/route', async (c) => {
    const d = c.get('driver');
    const date = c.req.query('date');
    return c.json({ ...(await routePayload(d.id, date || today(), !date)), country_code: config.countryCode, currency: config.currency, office_phone: await officePhone(), timezone });
  });

  drv.get('/route/geometry', (c) => {
    const date = c.req.query('date');
    return routeGeometry(c, c.get('driver').id, date || today(), !date);
  });

  drv.post('/route/optimize', async (c) => {
    const { body } = await readInput(c);
    return c.json(await optimizeFor(c.get('driver').id, body.date || today(), routePoint(body), undefined, !body.date));
  });

  async function finishStop(c, status) {
    const stop = await driverStop(c);
    const { body, files: up } = await readInput(c);
    const actionId = body.action_id || crypto.randomUUID();
    if (typeof actionId !== 'string' || !/^[a-f0-9-]{36}$/i.test(actionId)) throw new HttpError(400, 'رقم العملية غلط');
    const receipt = () => db.get('SELECT * FROM driver_stop_actions WHERE id = ? AND stop_id = ? AND driver_id = ?',
      actionId, stop.id, stop.driver_id);
    if (await receipt()) return c.json(serializeStop(await stopById(stop.id)));
    if (stop.status !== 'pending') throw new HttpError(409, 'الطلب اتحدث بالفعل، حدّث القائمة');
    if (stop.date > today()) throw new HttpError(409, 'الطلب ده مش لليوم');
    const reason = status === 'failed' ? String(body.reason ?? '').trim().slice(0, 300) : null;
    if (status === 'failed' && !reason) throw new HttpError(400, 'اختار السبب');
    let cash = 0;
    if (status === 'done') {
      const amount = body.collected_amount;
      const missing = amount == null || (typeof amount === 'string' && amount.trim() === '');
      if (missing && stop.cod_amount > 0) throw new HttpError(400, 'اكتب المبلغ اللي استلمته');
      cash = missing ? 0 : parseMoney(amount);
      if (!Number.isFinite(cash)) throw new HttpError(400, 'المبلغ غلط');
      if (Math.round(cash * 100) !== Math.round(stop.cod_amount * 100)) {
        throw new HttpError(409, 'لا يمكن تأكيد الطلب. مبلغ التحصيل لا يطابق المطلوب. يرجى الاتصال بالمكتب.');
      }
      if (stop.depends_on && (await stopById(stop.depends_on))?.status !== 'done') {
        throw new HttpError(409, 'لازم تكمّل الاستلام المرتبط الأول');
      }
    }
    const [proof] = await saveFiles(up.proof, 1);
    const result = await db.run(`INSERT OR IGNORE INTO driver_stop_actions (id, stop_id, driver_id, status, reason, cash, proof)
      SELECT ?, s.id, s.driver_id, ?, ?, ?, ? FROM stops s
      WHERE s.id = ? AND s.driver_id = ? AND s.status = 'pending'
        AND (? = 'failed' OR ROUND(s.cod_amount * 100) = ROUND(? * 100))
        AND (? = 'failed' OR s.depends_on IS NULL OR EXISTS (SELECT 1 FROM stops p WHERE p.id = s.depends_on AND p.status = 'done'))`,
    actionId, status, reason, cash, proof ?? null, stop.id, stop.driver_id, status, cash, status);
    if (!result.changes && !(await receipt())) throw new HttpError(409, 'الطلب اتحدث بالفعل، حدّث القائمة');
    const updated = serializeStop(await stopById(stop.id));
    if (result.changes) notify(c, 'stop.status_changed', updated);
    return c.json(updated);
  }

  drv.post('/stops/:id/cash-alert', async (c) => {
    const stop = await driverStop(c);
    const { body } = await readInput(c);
    const entered = Math.round(parseMoney(body.entered_amount) * 100);
    if (!Number.isSafeInteger(entered) || entered < 0) throw new HttpError(400, 'المبلغ غلط');
    const result = await db.run(`INSERT INTO cash_alerts (stop_id, driver_id, expected_cents, entered_cents, reported_at)
      SELECT id, driver_id, ROUND(cod_amount * 100), ?, ? FROM stops
      WHERE id = ? AND driver_id = ? AND status = 'pending' AND cod_amount > 0 AND ROUND(cod_amount * 100) <> ?
      ON CONFLICT(stop_id, driver_id) WHERE closed_at IS NULL DO UPDATE SET
      expected_cents=excluded.expected_cents, entered_cents=excluded.entered_cents, reported_at=excluded.reported_at`,
    entered, new Date().toISOString(), stop.id, stop.driver_id, entered);
    if (!result.changes) throw new HttpError(409, 'الطلب اتحدث بالفعل، حدّث القائمة');
    return c.body(null, 204);
  });

  drv.post('/stops/:id/done', (c) => finishStop(c, 'done'));
  drv.post('/stops/:id/failed', (c) => finishStop(c, 'failed'));

  drv.post('/stops/:id/undo', async (c) => {
    const s = await driverStop(c);
    const changed = await db.run(`UPDATE stops SET status = 'pending', fail_reason = NULL, collected_amount = NULL,
      completed_at = NULL, updated_at = datetime('now') WHERE id = ? AND driver_id = ? AND COALESCE(collected_amount, 0) = 0
      AND NOT EXISTS (SELECT 1 FROM stops linked WHERE linked.depends_on = ? AND linked.status = 'done')`, s.id, s.driver_id, s.id);
    if (!changed.changes) throw new HttpError(409, 'اطلب من الإدارة مراجعة الطلب قبل إرجاعه');
    const updated = serializeStop(await stopById(s.id));
    notify(c, 'stop.status_changed', updated);
    return c.json(updated);
  });

  drv.post('/logout', async (c) => {
    await db.run('DELETE FROM sessions WHERE token = ?', bearer(c));
    return c.body(null, 204);
  });

  // ---------------- admin / ops / external system ----------------
  const admin = new Hono();
  admin.use('*', requireAdmin);

  admin.get('/dispatch/locations', async (c) => {
    const drivers = await db.all(`SELECT d.id AS driver_id, d.name, t.started_at, t.stopped_at,
      t.lat, t.lng, t.accuracy, t.sampled_at, t.sample_tracking_id IS t.tracking_id AND t.sampled_at IS NOT NULL AS current_fix
      FROM drivers d LEFT JOIN driver_tracking t ON t.driver_id=d.id
      WHERE d.active=1 ORDER BY d.name`);
    return c.json({ now: Date.now(), drivers }, 200, { 'Cache-Control': 'private, no-store' });
  });

  admin.get('/me', (c) => c.json({ ok: true, today: today(), currency: config.currency }));

  admin.put('/dispatch/office-phone', async (c) => {
    const { body } = await readInput(c);
    const supplied = String(body.phone ?? '').trim();
    const phone = supplied.replace(/[ ().-]/g, '');
    if (phone && !/^\+?\d{7,15}$/.test(phone)) throw new HttpError(400, 'رقم المكتب غلط');
    if (supplied && !phone) throw new HttpError(400, 'رقم المكتب غلط');
    await db.run(`INSERT INTO dispatch_settings (key, value) VALUES ('office_phone', ?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value`, phone);
    return c.json({ office_phone: phone });
  });

  admin.get('/dispatch/settings', async (c) => c.json({
    office_phone: await officePhone(),
    warehouses: await db.all('SELECT id, name, lat, lng FROM warehouses ORDER BY name'),
  }));

  admin.post('/dispatch/warehouses', async (c) => {
    const { body } = await readInput(c);
    const name = String(body.name ?? '').trim();
    if (!name || name.length > 80) throw new HttpError(400, 'اكتب اسم المخزن');
    const { lat, lng } = routePoint(body);
    const result = await db.run('INSERT OR IGNORE INTO warehouses (name, lat, lng) VALUES (?, ?, ?)', name, lat, lng);
    if (!result.changes) throw new HttpError(409, 'اسم المخزن مستخدم');
    return c.json({ id: result.lastId, name, lat, lng }, 201);
  });

  admin.delete('/dispatch/warehouses/:id', async (c) => {
    await db.run('DELETE FROM warehouses WHERE id = ?', Number(c.req.param('id')));
    return c.body(null, 204);
  });

  admin.get('/dispatch/cash-alerts', async (c) => c.json(await db.all(`SELECT a.*, s.external_ref, s.customer_name, d.name AS driver_name
    FROM cash_alerts a LEFT JOIN stops s ON s.id = a.stop_id LEFT JOIN drivers d ON d.id = a.driver_id
    WHERE a.closed_at IS NULL ORDER BY a.reported_at DESC, a.id DESC`)));

  admin.post('/dispatch/cash-alerts/:id/close', async (c) => {
    const { body } = await readInput(c);
    await db.run('UPDATE cash_alerts SET closed_at = ? WHERE id = ? AND reported_at = ? AND closed_at IS NULL',
      new Date().toISOString(), Number(c.req.param('id')), String(body.reported_at || ''));
    return c.body(null, 204);
  });

  admin.get('/dispatch/cash-report', async (c) => c.json(
    await cashReport(db, dispatchDate(c.req.query('date')), timezone),
    200, { 'Cache-Control': 'private, no-store' }
  ));

  admin.post('/dispatch/handovers', async (c) => {
    const { body } = await readInput(c);
    const id = String(body.id || '');
    if (!/^[a-f0-9-]{36}$/i.test(id)) throw new HttpError(400, 'رقم العملية غلط');
    const driverId = Number(body.driver_id);
    const receivedBy = String(body.received_by || '').trim();
    const cents = Math.round(parseMoney(body.amount) * 100);
    if (!Number.isSafeInteger(driverId) || driverId < 1 || !Number.isSafeInteger(cents) || cents <= 0) {
      throw new HttpError(400, 'المبلغ غلط');
    }
    if (!receivedBy || receivedBy.length > 100) throw new HttpError(400, 'اكتب اسم مستلم العهدة');
    const now = new Date();
    const date = todayIn(timezone, now);
    const result = await insertHandover(db, { id, driverId, cents, receivedBy, date, now: now.toISOString() });
    const recorded = await db.get('SELECT * FROM cash_handovers WHERE id = ?', id);
    if (!recorded || recorded.driver_id !== driverId || recorded.cents !== cents || recorded.received_by !== receivedBy) {
      throw new HttpError(409, 'راجع الرصيد قبل تسجيل استلام العهدة');
    }
    return c.json(recorded, result.changes ? 201 : 200);
  });


  admin.post('/parse-link', async (c) => {
    const { body } = await readInput(c);
    try {
      return c.json(await resolveMapsLink(body.url, { fetchImpl, googleApiKey: config.googleMapsApiKey }));
    } catch (e) { throw new HttpError(400, e.message); }
  });

  // السواقين
  admin.get('/drivers', async (c) => c.json(await db.all('SELECT * FROM drivers ORDER BY active DESC, name')));

  admin.post('/drivers', async (c) => {
    const { body } = await readInput(c);
    const name = String(body.name ?? '').trim();
    const phone = phoneKey(body.phone);
    const pin = digits(body.pin);
    const lang = LANGS.includes(body.lang) ? body.lang : 'ar';
    if (!name || !phone) throw new HttpError(400, 'الاسم والرقم مطلوبين');
    if (pin.length < 4) throw new HttpError(400, 'الكود (PIN) لازم 4 أرقام على الأقل');
    if (await driverByPhone(phone)) throw new HttpError(409, 'فيه سواق بنفس الرقم');
    const r = await db.run('INSERT INTO drivers (name, phone, pin, lang) VALUES (?, ?, ?, ?)', name, phone, pin, lang);
    return c.json(await driverById(r.lastId), 201);
  });

  admin.patch('/drivers/:id', async (c) => {
    const { body } = await readInput(c);
    const d = await driverById(Number(c.req.param('id')));
    if (!d) throw new HttpError(404, 'السواق مش موجود');
    const f = {};
    if (body.name !== undefined) f.name = String(body.name).trim();
    if (body.phone !== undefined) {
      f.phone = phoneKey(body.phone);
      if (!f.phone) throw new HttpError(400, 'الاسم والرقم مطلوبين');
      const other = await driverByPhone(f.phone);
      if (other && other.id !== d.id) throw new HttpError(409, 'فيه سواق بنفس الرقم');
    }
    if (body.pin !== undefined) {
      f.pin = digits(body.pin);
      if (f.pin.length < 4) throw new HttpError(400, 'الكود (PIN) لازم 4 أرقام على الأقل');
    }
    if (body.active !== undefined) f.active = body.active ? 1 : 0;
    if (LANGS.includes(body.lang)) f.lang = body.lang;
    const cols = Object.keys(f);
    if (cols.length) {
      try {
        await db.run(`UPDATE drivers SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...cols.map((k) => f[k]), d.id);
      } catch (e) {
        if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'فيه سواق بنفس الرقم');
        throw e;
      }
      if (f.pin || f.active === 0) await db.run('DELETE FROM sessions WHERE driver_id = ?', d.id);
    }
    return c.json(await driverById(d.id));
  });

  admin.delete('/drivers/:id', async (c) => {
    const id = Number(c.req.param('id'));
    const busy = await db.get(`SELECT 1 FROM stops WHERE driver_id = ? AND (status = 'pending' OR COALESCE(collected_amount, 0) > 0) LIMIT 1`, id);
    if (busy) throw new HttpError(409, 'السواق عليه طلبات لسه أو فلوس اتحصّلت. وقّفه بدل ما تمسحه، أو انقل طلباته الأول');
    await db.run('DELETE FROM drivers WHERE id = ?', id);
    return c.body(null, 204);
  });

  // الطلبات (نقاط التسليم والاستلام)
  admin.get('/stops', async (c) => {
    const q = c.req.query();
    const where = [];
    const args = [];
    if (q.date) {
      if (q.overdue === '1' && q.date === today()) {
        const since = new Date(Date.parse(q.date + 'T00:00:00Z') - 86400000).toISOString();
        where.push("(date = ? OR (date < ? AND (status = 'pending' OR completed_at >= ?)))");
        args.push(q.date, q.date, since);
      } else { where.push('date = ?'); args.push(q.date); }
    }
    if (q.driver_id === 'none') where.push('driver_id IS NULL');
    else if (q.driver_id) { where.push('driver_id = ?'); args.push(Number(q.driver_id)); }
    if (q.status) { where.push('status = ?'); args.push(q.status); }
    if (q.type) { where.push('type = ?'); args.push(q.type); }
    if (q.external_ref) { where.push('external_ref = ?'); args.push(q.external_ref); }
    const sql = `SELECT * FROM stops ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY date DESC, driver_id, seq IS NULL, seq, id LIMIT 1000`;
    const stops = await db.all(sql, ...args);
    return c.json(stops.filter(s => !q.date || s.date === q.date || s.status === 'pending' ||
      (s.completed_at && todayIn(timezone, new Date(s.completed_at)) === q.date)).map(serializeStop));
  });

  admin.get('/stops/:id', async (c) => {
    const s = await stopById(Number(c.req.param('id')));
    if (!s) throw new HttpError(404, 'الطلب مش موجود');
    return c.json(serializeStop(s));
  });

  admin.post('/stops', async (c) => {
    const { body, files: up } = await readInput(c);
    const f = await buildStopFields(body);
    const uploaded = await saveFiles(up.photos, 10);
    if (uploaded.length) f.photos = JSON.stringify([...JSON.parse(f.photos || '[]'), ...uploaded]);
    const s = serializeStop(await insertStop(f));
    notify(c, 'stop.created', s);
    return c.json(s, 201);
  });

  admin.post('/stops/bulk', async (c) => {
    const { body } = await readInput(c);
    const list = Array.isArray(body.stops) ? body.stops : null;
    if (!list) throw new HttpError(400, 'ابعت { "stops": [...] }');
    if (list.length > 500) throw new HttpError(400, 'أقصى عدد 500 طلب في المرة');
    const created = [];
    const skipped = [];
    const errors = [];
    for (let i = 0; i < list.length; i++) {
      try {
        const stop = await insertStop(await buildStopFields(list[i] || {}), true);
        if (stop) created.push(serializeStop(stop));
        else skipped.push({ index: i, external_ref: list[i]?.external_ref ?? null });
      } catch (e) {
        errors.push({ index: i, external_ref: list[i]?.external_ref ?? null, error: e.message });
      }
    }
    return c.json({ created, skipped, errors }, errors.length && !created.length && !skipped.length ? 400 : 201);
  });

  admin.get('/stops/:id/history', async (c) => {
    const id = Number(c.req.param('id'));
    const events = await db.all(`SELECT *, NULL AS from_date, NULL AS to_date, NULL AS reason
      FROM stop_history WHERE stop_id = ?
      UNION ALL
      SELECT id, stop_id, NULL, previous_status, 'pending', NULL, NULL, recorded_at, from_date, to_date, reason
      FROM stop_reschedules WHERE stop_id = ?
      ORDER BY recorded_at DESC, id DESC`, id, id);
    return c.json(events);
  });

  admin.post('/stops/:id/reschedule', async (c) => {
    const { body } = await readInput(c);
    const date = dispatchDate(body.date);
    if (date < today()) throw new HttpError(400, 'اختار تاريخ من النهارده أو بعده');
    const id = Number(c.req.param('id'));
    const changed = await db.run(`UPDATE stops SET date = ?, seq = NULL, status = 'pending', completed_at = NULL,
      fail_reason = NULL, collected_amount = NULL, updated_at = datetime('now')
      WHERE id = ? AND status IN ('failed', 'pending') AND COALESCE(collected_amount, 0) = 0
        AND date = ? AND status = ?`, date, id, String(body.previous_date || ''), String(body.previous_status || ''));
    if (!changed.changes) throw new HttpError(409, 'الطلب اتحدث بالفعل، حدّث القائمة');
    const stop = await stopById(id);
    notify(c, 'stop.updated', serializeStop(stop));
    return c.json(serializeStop(stop));
  });

  admin.patch('/stops/:id', async (c) => {
    const id = Number(c.req.param('id'));
    const { body } = await readInput(c);
    const before = await stopById(id);
    if (!before) throw new HttpError(404, 'الطلب مش موجود');
    const f = await buildStopFields(body, { partial: true });
    const type = f.type ?? before.type;
    const ref = f.external_ref === undefined ? before.external_ref : f.external_ref;
    if ((f.type !== undefined || f.external_ref !== undefined) && type === 'delivery' && await invoiceTaken(ref, id)) {
      throw new HttpError(409, 'رقم الفاتورة ده متسجل على طلب تسليم تاني');
    }
    if (f.depends_on !== undefined || f.date !== undefined) {
      await checkDependency(id, f.depends_on === undefined ? before.depends_on : f.depends_on, f.date ?? before.date);
    }
    if (f.cod_amount !== undefined && before.status !== 'pending' && body.status !== 'pending' &&
        Math.round(f.cod_amount * 100) !== Math.round(before.cod_amount * 100)) {
      throw new HttpError(409, 'رجّع الطلب لـ"مستني" الأول قبل ما تغيّر مبلغ التحصيل');
    }
    if (body.status !== undefined) {
      if (!STATUSES.includes(body.status)) throw new HttpError(400, 'الحالة غلط');
      if (body.status === 'done') {
        const expected = f.cod_amount ?? before.cod_amount;
        if (Math.round((before.collected_amount ?? 0) * 100) !== Math.round(expected * 100)) {
          throw new HttpError(409, 'لا يمكن تأكيد الطلب. مبلغ التحصيل لا يطابق المطلوب. يرجى الاتصال بالمكتب.');
        }
        const dependency = f.depends_on === undefined ? before.depends_on : f.depends_on;
        if (dependency && (await stopById(dependency))?.status !== 'done') {
          throw new HttpError(409, 'لازم تكمّل الاستلام المرتبط الأول');
        }
      }
      if (body.status === 'pending' && await db.get("SELECT id FROM stops WHERE depends_on = ? AND status = 'done' LIMIT 1", id)) {
        throw new HttpError(409, 'اطلب من الإدارة مراجعة الطلب قبل إرجاعه');
      }
      f.status = body.status;
      if (f.status === 'pending') Object.assign(f, { completed_at: null, fail_reason: null, collected_amount: null });
    }
    if (f.driver_id !== undefined && f.driver_id !== before.driver_id) f.seq = null;
    if (f.date !== undefined && f.date !== before.date) f.seq = null;
    const s = serializeStop(await updateStop(id, f));
    if (f.status && f.status !== before.status) notify(c, 'stop.status_changed', s);
    return c.json(s);
  });

  admin.post('/stops/:id/photos', async (c) => {
    const s = await stopById(Number(c.req.param('id')));
    if (!s) throw new HttpError(404, 'الطلب مش موجود');
    const { files: up } = await readInput(c);
    const photos = [...JSON.parse(s.photos), ...(await saveFiles(up.photos, 10))];
    return c.json(serializeStop(await updateStop(s.id, { photos: JSON.stringify(photos) })));
  });

  admin.delete('/stops/:id', async (c) => {
    const id = Number(c.req.param('id'));
    if (c.req.query('force') === '1') {
      // حذف نهائي: لازم رقم الطلب يتكتب للتأكيد. بيمسح الطلب وسجل تحصيله، فالمبلغ بيتشال من عهدة السواق.
      if (c.req.query('confirm') !== String(id)) throw new HttpError(400, 'اكتب رقم الطلب للتأكيد');
      if (!(await stopById(id))) return c.body(null, 204);
      await db.batch([
        ['UPDATE stops SET depends_on = NULL WHERE depends_on = ?', [id]],
        ['DELETE FROM stop_history WHERE stop_id = ?', [id]],
        ['DELETE FROM driver_stop_actions WHERE stop_id = ?', [id]],
        ['DELETE FROM cash_alerts WHERE stop_id = ?', [id]],
        ['DELETE FROM stop_reschedules WHERE stop_id = ?', [id]],
        ['DELETE FROM stops WHERE id = ?', [id]],
      ]);
      return c.body(null, 204);
    }
    const deleted = await db.run(`DELETE FROM stops WHERE id = ? AND COALESCE(collected_amount, 0) = 0
      AND NOT EXISTS (SELECT 1 FROM stop_history WHERE stop_id = ? AND (before_cash > 0 OR after_cash > 0))
      AND NOT EXISTS (SELECT 1 FROM stops WHERE depends_on = ?)`, id, id, id);
    if (!deleted.changes && await stopById(id)) throw new HttpError(409, 'الطلب مرتبط باستلام أو فيه سجل تحصيل ولا يمكن حذفه');
    return c.body(null, 204);
  });

  // المسار
  admin.get('/routes', async (c) => {
    const driverId = Number(c.req.query('driver_id'));
    if (!(await driverById(driverId))) throw new HttpError(400, 'driver_id مطلوب');
    const date = c.req.query('date') || today();
    return c.json(await routePayload(driverId, date, c.req.query('overdue') === '1' && date === today()));
  });

  admin.get('/routes/geometry', async (c) => {
    const driverId = Number(c.req.query('driver_id'));
    if (!(await driverById(driverId))) throw new HttpError(400, 'driver_id مطلوب');
    const date = c.req.query('date') || today();
    return routeGeometry(c, driverId, date, c.req.query('overdue') === '1' && date === today());
  });

  admin.post('/routes/optimize', async (c) => {
    const { body } = await readInput(c);
    const driverId = Number(body.driver_id);
    if (!(await driverById(driverId))) throw new HttpError(400, 'driver_id مطلوب');
    const date = body.date || today();
    return c.json(await optimizeFor(driverId, date, body.start, body.end, body.include_overdue === true && date === today()));
  });

  admin.put('/routes/order', async (c) => {
    const { body } = await readInput(c);
    const ids = Array.isArray(body.order) ? body.order.map(Number) : null;
    if (!ids || !ids.length || !ids.every(Number.isSafeInteger) || new Set(ids).size !== ids.length) {
      throw new HttpError(400, 'order مطلوب');
    }
    const driverId = Number(body.driver_id);
    if (!(await driverById(driverId))) throw new HttpError(400, 'driver_id مطلوب');
    const date = dispatchDate(body.date);
    const overdue = body.include_overdue === true && date === today();
    const stops = await routeStops(driverId, date, overdue);
    const pending = stops.filter(stop => stop.status === 'pending');
    const byId = new Map(pending.map(stop => [stop.id, stop]));
    const order = new Map(ids.map((id, i) => [id, i]));
    const previous = body.previous_order;
    if (ids.length !== pending.length || ids.some(id => !byId.has(id)) ||
        (previous && (!Array.isArray(previous) || previous.length !== pending.length || pending.some((stop, i) => stop.id !== previous[i])))) {
      throw new HttpError(409, 'الطلب اتحدث بالفعل، حدّث القائمة');
    }
    if (pending.some(stop => order.has(stop.depends_on) && order.get(stop.depends_on) > order.get(stop.id))) {
      throw new HttpError(409, 'لازم تكمّل الاستلام المرتبط الأول');
    }
    const entries = JSON.stringify(ids.map(id => {
      const { seq, depends_on } = byId.get(id);
      return { id, seq, depends_on };
    }));
    const result = await db.run(`WITH requested AS (
      SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.seq') AS seq,
        json_extract(value, '$.depends_on') AS dependency, key + 1 + ? AS next_seq FROM json_each(?)
    ), current AS MATERIALIZED (
      SELECT id, seq, depends_on FROM stops WHERE driver_id = ? AND status = 'pending' AND
        (date = ? OR (? = 1 AND date < ?))
    )
    UPDATE stops SET seq = (SELECT next_seq FROM requested WHERE requested.id = stops.id)
    WHERE id IN (SELECT id FROM requested) AND
      (SELECT COUNT(*) FROM current) = ? AND
      NOT EXISTS (SELECT 1 FROM current c LEFT JOIN requested r ON r.id = c.id
        WHERE r.id IS NULL OR r.seq IS NOT c.seq OR r.dependency IS NOT c.depends_on)`,
    Math.max(0, ...stops.filter(stop => stop.status !== 'pending').map(stop => stop.seq || 0)),
    entries, driverId, date, overdue ? 1 : 0, date, ids.length);
    if (result.changes !== ids.length) throw new HttpError(409, 'الطلب اتحدث بالفعل، حدّث القائمة');
    return c.json(await routePayload(driverId, date, overdue));
  });

  app.route('/api/driver', drv);
  app.route('/api', admin);

  app.notFound((c) => {
    if (c.req.path.startsWith('/api/')) {
      return c.json({ error: translate('مش موجود', requestLang((h) => c.req.header(h))) }, 404);
    }
    return c.text('Not found', 404);
  });

  app.onError((err, c) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    const message = status >= 500 ? 'حصل خطأ في السيرفر' : err.message || 'خطأ';
    return c.json({ error: translate(message, requestLang((h) => c.req.header(h))) }, status);
  });

  return app;
}

module.exports = { createApp, todayIn, HttpError };
