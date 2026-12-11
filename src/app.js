'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const multer = require('multer');
const { resolveMapsLink } = require('./lib/maps-link');
const { optimizeRoute } = require('./lib/optimize');
const { LANGS, translate, requestLang } = require('./messages');

const STOP_TYPES = ['delivery', 'pickup'];
const STATUSES = ['pending', 'done', 'failed'];

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const digits = (s) => String(s ?? '').replace(/\D/g, '');

function todayIn(tz) {
  // YYYY-MM-DD بتوقيت المنطقة
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function createApp({ db, config, fetchImpl = fetch }) {
  const app = express();
  const tz = config.timezone || process.env.TZ || 'Africa/Cairo';
  const today = () => todayIn(tz);

  fs.mkdirSync(config.uploadsDir, { recursive: true });
  const upload = multer({
    storage: multer.diskStorage({
      destination: config.uploadsDir,
      filename: (_req, file, cb) => {
        const ext = (path.extname(file.originalname || '').toLowerCase().match(/^\.(jpe?g|png|webp|heic|gif)$/) || ['.jpg'])[0];
        cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
      },
    }),
    limits: { fileSize: 10 * 1024 * 1024, files: 10 },
    fileFilter: (_req, file, cb) =>
      file.mimetype.startsWith('image/') ? cb(null, true) : cb(new HttpError(400, 'مسموح بالصور بس')),
  });
  const fileUrl = (f) => `/uploads/${f.filename}`;

  app.use(express.json({ limit: '2mb' }));

  // ---------------- helpers ----------------
  const q = {
    driverById: db.prepare('SELECT * FROM drivers WHERE id = ?'),
    driverByPhone: db.prepare('SELECT * FROM drivers WHERE phone = ?'),
    stopById: db.prepare('SELECT * FROM stops WHERE id = ?'),
    stopByRef: db.prepare('SELECT id FROM stops WHERE external_ref = ? ORDER BY id DESC LIMIT 1'),
    session: db.prepare('SELECT * FROM sessions WHERE token = ?'),
  };

  function serializeStop(s) {
    if (!s) return s;
    return {
      ...s,
      photos: JSON.parse(s.photos || '[]'),
      has_cod: s.cod_amount > 0,
      nav_url: `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}&travelmode=driving`,
    };
  }

  function notify(event, data) {
    if (!config.webhookUrl) return;
    fetchImpl(config.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event, at: new Date().toISOString(), data }),
    }).catch((e) => console.warn(`[webhook] ${e.message}`));
  }

  function resolveDriverId(input) {
    if (input.driver_id !== undefined && input.driver_id !== null && input.driver_id !== '') {
      const d = q.driverById.get(Number(input.driver_id));
      if (!d) throw new HttpError(400, 'السواق مش موجود');
      return d.id;
    }
    if (input.driver_phone) {
      const d = q.driverByPhone.get(digits(input.driver_phone));
      if (!d) throw new HttpError(400, 'مفيش سواق بالرقم ده');
      return d.id;
    }
    return input.driver_id === null || input.driver_id === '' ? null : undefined;
  }

  async function resolveLocation(input) {
    const lat = input.lat !== undefined && input.lat !== '' ? Number(input.lat) : NaN;
    const lng = input.lng !== undefined && input.lng !== '' ? Number(input.lng) : NaN;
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
    for (const k of ['phone', 'address', 'notes', 'external_ref', 'maps_url']) {
      if (input[k] !== undefined) f[k] = input[k] === null ? null : String(input[k]).trim();
    }
    if (input.cod_amount !== undefined) {
      const v = Number(input.cod_amount || 0);
      if (!Number.isFinite(v) || v < 0) throw new HttpError(400, 'مبلغ التحصيل غلط');
      f.cod_amount = v;
    } else if (!partial) f.cod_amount = 0;
    if (input.pieces !== undefined) {
      const v = parseInt(input.pieces, 10);
      if (!Number.isInteger(v) || v < 0) throw new HttpError(400, 'عدد القطع غلط');
      f.pieces = v;
    } else if (!partial) f.pieces = 1;
    if (input.date !== undefined || !partial) {
      const d = input.date || today();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new HttpError(400, 'التاريخ لازم يكون YYYY-MM-DD');
      f.date = d;
    }
    const driverId = resolveDriverId(input);
    if (driverId !== undefined) f.driver_id = driverId;

    if (input.depends_on !== undefined || input.depends_on_ref !== undefined) {
      let dep = input.depends_on ? Number(input.depends_on) : null;
      if (!dep && input.depends_on_ref) dep = q.stopByRef.get(String(input.depends_on_ref))?.id ?? null;
      if (dep && !q.stopById.get(dep)) throw new HttpError(400, 'الطلب المرتبط (depends_on) مش موجود');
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

  function insertStop(f) {
    const cols = Object.keys(f);
    const r = db
      .prepare(`INSERT INTO stops (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
      .run(...cols.map((c) => f[c]));
    return q.stopById.get(Number(r.lastInsertRowid));
  }

  function updateStop(id, f) {
    const cols = Object.keys(f);
    if (cols.length) {
      db.prepare(`UPDATE stops SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
        .run(...cols.map((c) => f[c]), id);
    }
    return q.stopById.get(id);
  }

  function routeStops(driverId, date) {
    return db
      .prepare('SELECT * FROM stops WHERE driver_id = ? AND date = ? ORDER BY seq IS NULL, seq, id')
      .all(driverId, date)
      .map(serializeStop);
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

  function googleRouteUrl(stops) {
    const pending = stops.filter((s) => s.status === 'pending').slice(0, 10);
    if (!pending.length) return null;
    const last = pending[pending.length - 1];
    const way = pending.slice(0, -1).map((s) => `${s.lat},${s.lng}`).join('|');
    return `https://www.google.com/maps/dir/?api=1&destination=${last.lat},${last.lng}${way ? `&waypoints=${encodeURIComponent(way)}` : ''}&travelmode=driving`;
  }

  function routePayload(driverId, date) {
    const stops = routeStops(driverId, date);
    const d = q.driverById.get(driverId);
    return {
      driver: d ? { id: d.id, name: d.name, phone: d.phone } : null,
      date,
      summary: summary(stops),
      google_maps_url: googleRouteUrl(stops),
      stops,
    };
  }

  async function optimizeFor(driverId, date, start) {
    const all = db.prepare('SELECT * FROM stops WHERE driver_id = ? AND date = ?').all(driverId, date);
    const finished = all
      .filter((s) => s.status !== 'pending')
      .sort((a, b) => String(a.completed_at).localeCompare(String(b.completed_at)));
    const pending = all.filter((s) => s.status === 'pending');
    const result = await optimizeRoute(pending, start || config.depot || null, {
      routing: config.routing, osrmUrl: config.osrmUrl, fetchImpl,
    });
    const setSeq = db.prepare('UPDATE stops SET seq = ? WHERE id = ?');
    db.exec('BEGIN');
    try {
      let n = 1;
      for (const s of finished) setSeq.run(n++, s.id);
      for (const id of result.order) setSeq.run(n++, id);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return { ...routePayload(driverId, date), optimization: { source: result.source, cost: result.cost, unit: result.unit } };
  }

  const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  // ---------------- auth ----------------
  function requireAdmin(req, _res, next) {
    const key = req.get('x-api-key') || (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!key || !safeEqual(key, config.adminApiKey)) return next(new HttpError(401, 'مفتاح API غلط'));
    next();
  }

  function requireDriver(req, _res, next) {
    const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const s = token && q.session.get(token);
    const d = s && q.driverById.get(s.driver_id);
    if (!d || !d.active) return next(new HttpError(401, 'سجّل دخول تاني'));
    req.driver = d;
    next();
  }

  function driverStop(req) {
    const s = q.stopById.get(Number(req.params.id));
    if (!s || s.driver_id !== req.driver.id) throw new HttpError(404, 'الطلب مش موجود');
    return s;
  }

  // ---------------- public ----------------
  app.get('/api/health', (_req, res) => res.json({ ok: true }));

  // ---------------- admin / ops / external system ----------------
  const admin = express.Router();
  admin.use(requireAdmin);

  admin.get('/me', (_req, res) => res.json({ ok: true, today: today(), currency: config.currency }));

  admin.post('/parse-link', ah(async (req, res) => {
    try {
      res.json(await resolveMapsLink(req.body?.url, { fetchImpl, googleApiKey: config.googleMapsApiKey }));
    } catch (e) { throw new HttpError(400, e.message); }
  }));

  // السواقين
  admin.get('/drivers', (_req, res) => {
    res.json(db.prepare('SELECT * FROM drivers ORDER BY active DESC, name').all());
  });
  admin.post('/drivers', (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    const phone = digits(req.body?.phone);
    const pin = digits(req.body?.pin);
    const lang = LANGS.includes(req.body?.lang) ? req.body.lang : 'ar';
    if (!name || !phone) throw new HttpError(400, 'الاسم والرقم مطلوبين');
    if (pin.length < 4) throw new HttpError(400, 'الكود (PIN) لازم 4 أرقام على الأقل');
    if (q.driverByPhone.get(phone)) throw new HttpError(409, 'فيه سواق بنفس الرقم');
    const r = db.prepare('INSERT INTO drivers (name, phone, pin, lang) VALUES (?, ?, ?, ?)').run(name, phone, pin, lang);
    res.status(201).json(q.driverById.get(Number(r.lastInsertRowid)));
  });
  admin.patch('/drivers/:id', (req, res) => {
    const d = q.driverById.get(Number(req.params.id));
    if (!d) throw new HttpError(404, 'السواق مش موجود');
    const f = {};
    if (req.body.name !== undefined) f.name = String(req.body.name).trim();
    if (req.body.phone !== undefined) f.phone = digits(req.body.phone);
    if (req.body.pin !== undefined) {
      f.pin = digits(req.body.pin);
      if (f.pin.length < 4) throw new HttpError(400, 'الكود (PIN) لازم 4 أرقام على الأقل');
    }
    if (req.body.active !== undefined) f.active = req.body.active ? 1 : 0;
    if (LANGS.includes(req.body.lang)) f.lang = req.body.lang;
    const cols = Object.keys(f);
    if (cols.length) {
      try {
        db.prepare(`UPDATE drivers SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((c) => f[c]), d.id);
      } catch (e) {
        if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'فيه سواق بنفس الرقم');
        throw e;
      }
      if (f.pin || f.active === 0) db.prepare('DELETE FROM sessions WHERE driver_id = ?').run(d.id);
    }
    res.json(q.driverById.get(d.id));
  });
  admin.delete('/drivers/:id', (req, res) => {
    db.prepare('DELETE FROM drivers WHERE id = ?').run(Number(req.params.id));
    res.status(204).end();
  });

  // الطلبات (نقاط التسليم والاستلام)
  admin.get('/stops', (req, res) => {
    const where = [];
    const args = [];
    if (req.query.date) { where.push('date = ?'); args.push(req.query.date); }
    if (req.query.driver_id === 'none') where.push('driver_id IS NULL');
    else if (req.query.driver_id) { where.push('driver_id = ?'); args.push(Number(req.query.driver_id)); }
    if (req.query.status) { where.push('status = ?'); args.push(req.query.status); }
    if (req.query.type) { where.push('type = ?'); args.push(req.query.type); }
    if (req.query.external_ref) { where.push('external_ref = ?'); args.push(req.query.external_ref); }
    const sql = `SELECT * FROM stops ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY date DESC, driver_id, seq IS NULL, seq, id LIMIT 1000`;
    res.json(db.prepare(sql).all(...args).map(serializeStop));
  });

  admin.get('/stops/:id', (req, res) => {
    const s = q.stopById.get(Number(req.params.id));
    if (!s) throw new HttpError(404, 'الطلب مش موجود');
    res.json(serializeStop(s));
  });

  admin.post('/stops', upload.array('photos', 10), ah(async (req, res) => {
    const f = await buildStopFields(req.body || {});
    const uploaded = (req.files || []).map(fileUrl);
    if (uploaded.length) f.photos = JSON.stringify([...JSON.parse(f.photos || '[]'), ...uploaded]);
    const s = insertStop(f);
    notify('stop.created', serializeStop(s));
    res.status(201).json(serializeStop(s));
  }));

  admin.post('/stops/bulk', ah(async (req, res) => {
    const list = Array.isArray(req.body?.stops) ? req.body.stops : null;
    if (!list) throw new HttpError(400, 'ابعت { "stops": [...] }');
    if (list.length > 500) throw new HttpError(400, 'أقصى عدد 500 طلب في المرة');
    const created = [];
    const errors = [];
    for (let i = 0; i < list.length; i++) {
      try {
        created.push(serializeStop(insertStop(await buildStopFields(list[i] || {}))));
      } catch (e) {
        errors.push({ index: i, external_ref: list[i]?.external_ref ?? null, error: e.message });
      }
    }
    res.status(errors.length && !created.length ? 400 : 201).json({ created, errors });
  }));

  admin.patch('/stops/:id', ah(async (req, res) => {
    const id = Number(req.params.id);
    const before = q.stopById.get(id);
    if (!before) throw new HttpError(404, 'الطلب مش موجود');
    const f = await buildStopFields(req.body || {}, { partial: true });
    if (req.body.status !== undefined) {
      if (!STATUSES.includes(req.body.status)) throw new HttpError(400, 'الحالة غلط');
      f.status = req.body.status;
      if (f.status === 'pending') Object.assign(f, { completed_at: null, fail_reason: null, collected_amount: null });
    }
    if (f.driver_id !== undefined && f.driver_id !== before.driver_id) f.seq = null;
    if (f.date !== undefined && f.date !== before.date) f.seq = null;
    const s = updateStop(id, f);
    if (f.status && f.status !== before.status) notify('stop.status_changed', serializeStop(s));
    res.json(serializeStop(s));
  }));

  admin.post('/stops/:id/photos', upload.array('photos', 10), (req, res) => {
    const s = q.stopById.get(Number(req.params.id));
    if (!s) throw new HttpError(404, 'الطلب مش موجود');
    const photos = [...JSON.parse(s.photos), ...(req.files || []).map(fileUrl)];
    res.json(serializeStop(updateStop(s.id, { photos: JSON.stringify(photos) })));
  });

  admin.delete('/stops/:id', (req, res) => {
    db.prepare('DELETE FROM stops WHERE id = ?').run(Number(req.params.id));
    res.status(204).end();
  });

  // المسار
  admin.get('/routes', (req, res) => {
    const driverId = Number(req.query.driver_id);
    if (!q.driverById.get(driverId)) throw new HttpError(400, 'driver_id مطلوب');
    res.json(routePayload(driverId, req.query.date || today()));
  });

  admin.post('/routes/optimize', ah(async (req, res) => {
    const driverId = Number(req.body?.driver_id);
    if (!q.driverById.get(driverId)) throw new HttpError(400, 'driver_id مطلوب');
    const start = req.body.start && Number.isFinite(+req.body.start.lat) && Number.isFinite(+req.body.start.lng)
      ? { lat: +req.body.start.lat, lng: +req.body.start.lng } : null;
    res.json(await optimizeFor(driverId, req.body.date || today(), start));
  }));

  admin.put('/routes/order', (req, res) => {
    // ترتيب يدوي: { driver_id, date, order: [stopId, ...] }
    const ids = Array.isArray(req.body?.order) ? req.body.order.map(Number) : null;
    if (!ids) throw new HttpError(400, 'order مطلوب');
    const setSeq = db.prepare('UPDATE stops SET seq = ? WHERE id = ? AND driver_id = ? AND date = ?');
    const driverId = Number(req.body.driver_id);
    const date = req.body.date || today();
    ids.forEach((id, i) => setSeq.run(i + 1, id, driverId, date));
    res.json(routePayload(driverId, date));
  });

  // ---------------- driver app ----------------
  const drv = express.Router();

  drv.post('/login', (req, res) => {
    const d = q.driverByPhone.get(digits(req.body?.phone));
    if (!d || !d.active || !safeEqual(d.pin, digits(req.body?.pin))) {
      throw new HttpError(401, 'الرقم أو الكود غلط');
    }
    const token = crypto.randomBytes(24).toString('hex');
    db.prepare('INSERT INTO sessions (token, driver_id) VALUES (?, ?)').run(token, d.id);
    res.json({ token, driver: { id: d.id, name: d.name, phone: d.phone, lang: d.lang }, country_code: config.countryCode, currency: config.currency });
  });

  drv.use(requireDriver);

  drv.get('/route', (req, res) => {
    res.json({ ...routePayload(req.driver.id, req.query.date || today()), country_code: config.countryCode, currency: config.currency });
  });

  drv.post('/route/optimize', ah(async (req, res) => {
    const start = Number.isFinite(+req.body?.lat) && Number.isFinite(+req.body?.lng) && req.body.lat !== null
      ? { lat: +req.body.lat, lng: +req.body.lng } : null;
    res.json(await optimizeFor(req.driver.id, req.body?.date || today(), start));
  }));

  drv.post('/stops/:id/done', upload.single('proof'), (req, res) => {
    const s = driverStop(req);
    const collected = req.body?.collected_amount !== undefined && req.body.collected_amount !== ''
      ? Number(req.body.collected_amount) : s.cod_amount;
    if (!Number.isFinite(collected) || collected < 0) throw new HttpError(400, 'المبلغ غلط');
    const updated = updateStop(s.id, {
      status: 'done',
      fail_reason: null,
      collected_amount: collected,
      proof_photo: req.file ? fileUrl(req.file) : s.proof_photo,
      completed_at: new Date().toISOString(),
    });
    notify('stop.status_changed', serializeStop(updated));
    res.json(serializeStop(updated));
  });

  drv.post('/stops/:id/failed', upload.single('proof'), (req, res) => {
    const s = driverStop(req);
    const reason = String(req.body?.reason ?? '').trim();
    if (!reason) throw new HttpError(400, 'اختار السبب');
    const updated = updateStop(s.id, {
      status: 'failed',
      fail_reason: reason,
      collected_amount: 0,
      proof_photo: req.file ? fileUrl(req.file) : s.proof_photo,
      completed_at: new Date().toISOString(),
    });
    notify('stop.status_changed', serializeStop(updated));
    res.json(serializeStop(updated));
  });

  drv.post('/stops/:id/undo', (req, res) => {
    const s = driverStop(req);
    const updated = updateStop(s.id, { status: 'pending', fail_reason: null, collected_amount: null, completed_at: null });
    notify('stop.status_changed', serializeStop(updated));
    res.json(serializeStop(updated));
  });

  drv.post('/logout', (req, res) => {
    db.prepare('DELETE FROM sessions WHERE token = ?').run((req.get('authorization') || '').replace(/^Bearer\s+/i, ''));
    res.status(204).end();
  });

  app.use('/api/driver', drv);
  app.use('/api', admin);

  // ---------------- static ----------------
  app.use('/uploads', express.static(config.uploadsDir, { maxAge: '7d' }));
  app.use('/vendor/leaflet', express.static(path.dirname(require.resolve('leaflet/dist/leaflet.js')), { maxAge: '30d' }));
  app.use('/vendor/urdu', express.static(path.dirname(require.resolve('@fontsource/noto-nastaliq-urdu/400.css')), { maxAge: '30d' }));
  app.use('/vendor/cairo', express.static(path.dirname(require.resolve('@fontsource/cairo/400.css')), { maxAge: '30d' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.get('/admin', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'admin.html')));

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'مش موجود')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    let status = err.status || 500;
    let message = err.message || 'خطأ';
    if (err instanceof multer.MulterError) { status = 400; message = `مشكلة في رفع الصور: ${err.message}`; }
    if (err.type === 'entity.parse.failed') { status = 400; message = 'JSON غلط'; }
    if (status >= 500) console.error(err);
    res.status(status).json({ error: translate(status >= 500 ? 'حصل خطأ في السيرفر' : message, requestLang(req)) });
  });

  return app;
}

module.exports = { createApp, todayIn };
