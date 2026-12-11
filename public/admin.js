'use strict';
/* لوحة الأوبريشن */

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => `${Math.round(Number(n) || 0).toLocaleString('en-US')} ج`;
const TYPE = { delivery: '📦 تسليم', pickup: '📥 استلام' };
const STATUS = { pending: 'مستني', done: 'تم', failed: 'مشكلة' };

const st = { key: localStorage.getItem('admin_key'), drivers: [], stops: [], route: null, selected: null, editing: null };
let map, layer;

async function api(method, url, body) {
  const opts = { method, headers: { 'X-API-Key': st.key } };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(url, opts);
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (res.status === 401) { showLogin(); throw new Error(data?.error || 'المفتاح غلط'); }
  if (!res.ok) { const e = new Error(data?.error || 'حصلت مشكلة'); e.data = data; throw e; }
  return data;
}

function toast(msg, ms = 2500) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('hidden'), ms);
}

// ---------------- login ----------------
function showLogin() { $('main').classList.add('hidden'); $('login').classList.remove('hidden'); }
async function login() {
  st.key = $('key').value.trim();
  try {
    const me = await api('GET', '/api/me');
    localStorage.setItem('admin_key', st.key);
    $('loginErr').textContent = '';
    boot(me.today);
  } catch (e) { $('loginErr').textContent = e.message; }
}
$('loginBtn').onclick = login;
$('key').onkeydown = (e) => e.key === 'Enter' && login();
$('logout').onclick = () => { localStorage.removeItem('admin_key'); location.reload(); };

// ---------------- tabs ----------------
document.querySelectorAll('[data-tab]').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b));
    $('tab-stops').classList.toggle('hidden', b.dataset.tab !== 'stops');
    $('tab-drivers').classList.toggle('hidden', b.dataset.tab !== 'drivers');
    if (b.dataset.tab === 'stops') setTimeout(() => map.invalidateSize(), 50);
  };
});

// ---------------- drivers ----------------
async function loadDrivers() {
  st.drivers = await api('GET', '/api/drivers');
  const active = st.drivers.filter((d) => d.active);
  const cur = $('driverFilter').value;
  $('driverFilter').innerHTML =
    active.map((d) => `<option value="${d.id}">🧑‍✈️ ${esc(d.name)}</option>`).join('') +
    '<option value="none">⚠️ طلبات من غير سواق</option><option value="all">كل الطلبات</option>';
  if (cur && [...$('driverFilter').options].some((o) => o.value === cur)) $('driverFilter').value = cur;
  else if (!active.length) $('driverFilter').value = 'all';

  $('driverRows').innerHTML = st.drivers.map((d) => `
    <tr>
      <td>${esc(d.name)}</td><td dir="ltr" style="text-align:right">${esc(d.phone)}</td><td><code>${esc(d.pin)}</code></td>
      <td>${d.active ? '<span class="badge b-done">شغال</span>' : '<span class="badge b-pending">موقوف</span>'}</td>
      <td style="white-space:nowrap">
        <button class="small" data-pin="${d.id}">تغيير الكود</button>
        <button class="small" data-toggle="${d.id}" data-active="${d.active}">${d.active ? 'إيقاف' : 'تشغيل'}</button>
        <button class="small danger" data-del="${d.id}">حذف</button>
      </td>
    </tr>`).join('') || '<tr><td colspan="5" class="muted">لسه مفيش سواقين. ضيف أول سواق فوق.</td></tr>';

  $('driverRows').querySelectorAll('[data-pin]').forEach((b) => (b.onclick = async () => {
    const pin = prompt('الكود الجديد (4 أرقام أو أكتر)');
    if (!pin) return;
    try { await api('PATCH', `/api/drivers/${b.dataset.pin}`, { pin }); toast('✅ اتغير'); loadDrivers(); } catch (e) { toast(`⚠️ ${e.message}`); }
  }));
  $('driverRows').querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = async () => {
    await api('PATCH', `/api/drivers/${b.dataset.toggle}`, { active: b.dataset.active !== '1' });
    loadDrivers();
  }));
  $('driverRows').querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    if (!confirm('حذف السواق؟ طلباته هتفضل موجودة من غير سواق.')) return;
    await api('DELETE', `/api/drivers/${b.dataset.del}`);
    loadDrivers().then(loadStops);
  }));
}

$('driverForm').onsubmit = async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  try {
    await api('POST', '/api/drivers', f);
    e.target.reset();
    toast('✅ السواق اتضاف');
    await loadDrivers();
    loadStops();
  } catch (err) { toast(`⚠️ ${err.message}`, 4000); }
};

// ---------------- stops ----------------
function driverName(id) { return st.drivers.find((d) => d.id === id)?.name || '—'; }
function currentDriverId() { const v = $('driverFilter').value; return /^\d+$/.test(v) ? Number(v) : null; }

async function loadStops() {
  const date = $('date').value;
  const dv = $('driverFilter').value;
  const driverId = currentDriverId();
  if (driverId) {
    st.route = await api('GET', `/api/routes?driver_id=${driverId}&date=${date}`);
    st.stops = st.route.stops;
  } else {
    st.route = null;
    st.stops = await api('GET', `/api/stops?date=${date}${dv === 'none' ? '&driver_id=none' : ''}`);
  }
  $('optimize').disabled = $('openGmaps').disabled = !driverId;
  renderChips();
  renderRows();
  drawMap(true);
}

const AVA = [['#6366f1', '#8b5cf6'], ['#0ea5e9', '#22d3ee'], ['#f43f5e', '#fb7185'], ['#10b981', '#34d399'], ['#f59e0b', '#fbbf24'], ['#8b5cf6', '#d946ef'], ['#14b8a6', '#2dd4bf'], ['#ef4444', '#f97316']];
function avaStyle(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const [a, b] = AVA[h % AVA.length];
  return `background:linear-gradient(135deg,${a},${b})`;
}
function grad(s) {
  if (s.status === 'done') return 'g-done';
  if (s.status === 'failed') return 'g-failed';
  return s.type === 'pickup' ? 'g-pickup' : 'g-delivery';
}

function renderChips() {
  const s = st.stops;
  const sum = (f) => s.reduce((a, x) => a + f(x), 0);
  const done = s.filter((x) => x.status === 'done').length;
  const failed = s.filter((x) => x.status === 'failed').length;
  const exp = sum((x) => x.cod_amount);
  const got = sum((x) => x.collected_amount || 0);
  const pct = s.length ? Math.round(((done + failed) / s.length) * 100) : 0;
  const stat = (g, ic, val, lbl, extra = '') => `<div class="stat${extra}"><div class="ic ${g}">${ic}</div><div style="flex:1"><b>${val}</b><span>${lbl}</span>`;
  $('chips').innerHTML = [
    stat('g-brand', '📋', s.length, `طلب · خلص <bdi dir="ltr">${pct}%</bdi>`) + '</div></div>',
    stat('g-delivery', '📦', s.filter((x) => x.type === 'delivery').length, 'تسليم') + '</div></div>',
    stat('g-pickup', '📥', s.filter((x) => x.type === 'pickup').length, 'استلام') + '</div></div>',
    stat('g-done', '✅', done, 'تم') + '</div></div>',
    stat('g-failed', '⚠️', failed, 'مشكلة') + '</div></div>',
    stat('g-gray', '🧺', sum((x) => x.pieces), 'قطعة') + '</div></div>',
    stat('g-cash', '💵', `${money(got)} <small class="muted">/ ${money(exp)}</small>`, 'اتحصّل من المطلوب', ' wide') +
      `<div class="bar"><i style="width:${exp ? Math.min(100, (got / exp) * 100) : 0}%"></i></div></div></div>`,
  ].join('');
  $('chips').querySelectorAll('.stat').forEach((el, i) => (el.style.animationDelay = `${i * 40}ms`));
}

function renderRows() {
  $('rows').innerHTML = st.stops.map((s, i) => `
    <tr data-id="${s.id}" class="${s.id === st.selected ? 'sel' : ''}">
      <td><div class="seq ${grad(s)}">${s.status === 'done' ? '✓' : s.status === 'failed' ? '!' : (s.seq ?? (st.route ? '·' : i + 1))}</div></td>
      <td><span class="badge b-${s.type}">${TYPE[s.type]}</span></td>
      <td><div class="who"><div class="ava" style="${avaStyle(s.customer_name)}">${esc(String(s.customer_name).trim().charAt(0))}</div><div><b>${esc(s.customer_name)}</b><div class="muted" dir="ltr" style="text-align:right">${esc(s.phone || '')}${s.external_ref ? ` · ${esc(s.external_ref)}` : ''}</div></div></div></td>
      <td class="cash">${s.cod_amount ? money(s.cod_amount) : '<span class="muted">—</span>'}</td>
      <td>${s.pieces}</td>
      <td><span class="badge b-${s.status}">${STATUS[s.status]}</span>${s.fail_reason ? `<div class="muted">${esc(s.fail_reason)}</div>` : ''}${s.proof_photo ? ` <a href="${esc(s.proof_photo)}" target="_blank" title="صورة الإثبات">📷</a>` : ''}</td>
      <td><select data-assign="${s.id}"><option value="">—</option>${st.drivers.filter((d) => d.active || d.id === s.driver_id).map((d) => `<option value="${d.id}" ${d.id === s.driver_id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></td>
      <td style="white-space:nowrap">
        <button class="small" data-edit="${s.id}">✏️</button>
        ${s.status !== 'pending' ? `<button class="small" data-reset="${s.id}" title="رجّعه مستني">↩️</button>` : ''}
        <button class="small danger" data-delstop="${s.id}">🗑</button>
      </td>
    </tr>`).join('') || '<tr><td colspan="8" class="emptyrow"><div>📭</div>مفيش طلبات في اليوم ده<br>اضغط "➕ طلب جديد" أو "📋 لصق من Excel"</td></tr>';

  $('rows').querySelectorAll('tr[data-id]').forEach((tr) => (tr.onclick = (e) => {
    if (e.target.closest('button,select,a')) return;
    selectStop(Number(tr.dataset.id));
  }));
  $('rows').querySelectorAll('[data-assign]').forEach((sel) => (sel.onchange = async () => {
    await api('PATCH', `/api/stops/${sel.dataset.assign}`, { driver_id: sel.value ? Number(sel.value) : null });
    toast('✅ اتنقل');
    loadStops();
  }));
  $('rows').querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => openStopForm(st.stops.find((s) => s.id === Number(b.dataset.edit)))));
  $('rows').querySelectorAll('[data-reset]').forEach((b) => (b.onclick = async () => {
    await api('PATCH', `/api/stops/${b.dataset.reset}`, { status: 'pending' });
    loadStops();
  }));
  $('rows').querySelectorAll('[data-delstop]').forEach((b) => (b.onclick = async () => {
    if (!confirm('حذف الطلب؟')) return;
    await api('DELETE', `/api/stops/${b.dataset.delstop}`);
    loadStops();
  }));
}

function selectStop(id) {
  st.selected = id;
  renderRows();
  drawMap(false);
  const s = st.stops.find((x) => x.id === id);
  if (s) map.setView([s.lat, s.lng], Math.max(map.getZoom(), 14));
  document.querySelector(`tr[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
}

// ---------------- map ----------------
function initMap() {
  map = L.map('amap').setView([30.0444, 31.2357], 11);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', { maxZoom: 20, subdomains: 'abcd', attribution: '© OpenStreetMap © CARTO' }).addTo(map);
  layer = L.layerGroup().addTo(map);
}

function drawMap(fit) {
  layer.clearLayers();
  st.stops.forEach((s, i) => {
    const sel = s.id === st.selected;
    const label = s.status === 'done' ? '✓' : s.status === 'failed' ? '!' : (s.seq ?? i + 1);
    const icon = L.divIcon({
      className: '',
      html: `<div class="mk${sel ? ' sel' : ''}"><div class="b ${grad(s)}">${label}</div></div>`,
      iconSize: [36, 46], iconAnchor: [18, 44],
    });
    L.marker([s.lat, s.lng], { icon, zIndexOffset: sel ? 1000 : 0 })
      .bindTooltip(`${TYPE[s.type]} · ${esc(s.customer_name)}${s.cod_amount ? ` · 💵 ${money(s.cod_amount)}` : ''}`)
      .on('click', () => selectStop(s.id))
      .addTo(layer);
  });
  if (st.route) {
    const pts = st.stops.map((s) => [s.lat, s.lng]);
    if (pts.length > 1) {
      L.polyline(pts, { color: '#fff', weight: 8, opacity: 0.9 }).addTo(layer);
      L.polyline(pts, { color: '#4f46e5', weight: 4, opacity: 0.85, dashArray: '1 9', lineCap: 'round' }).addTo(layer);
    }
  }
  if (fit && st.stops.length) map.fitBounds(L.latLngBounds(st.stops.map((s) => [s.lat, s.lng])).pad(0.15));
}

// ---------------- stop form ----------------
function fillDriverSelect(sel, value) {
  sel.innerHTML = '<option value="">— بدون سواق —</option>' +
    st.drivers.filter((d) => d.active || d.id === value).map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('');
  sel.value = value ?? '';
}

async function openStopForm(stop = null) {
  st.editing = stop;
  const f = $('stopForm');
  f.reset();
  $('formErr').textContent = '';
  $('linkStatus').textContent = '';
  $('stopTitle').textContent = stop ? `تعديل: ${stop.customer_name}` : 'طلب جديد';
  fillDriverSelect(f.driver_id, stop ? stop.driver_id : currentDriverId());
  f.date.value = stop?.date || $('date').value;

  // قائمة الاستلامات لنفس اليوم عشان نربط التسليم بيها
  const pickups = (await api('GET', `/api/stops?date=${f.date.value}&type=pickup`)).filter((p) => p.id !== stop?.id);
  f.depends_on.innerHTML = '<option value="">—</option>' + pickups.map((p) => `<option value="${p.id}">📥 ${esc(p.customer_name)}${p.external_ref ? ` (${esc(p.external_ref)})` : ''}</option>`).join('');

  if (stop) {
    f.type.value = stop.type;
    for (const k of ['maps_url', 'customer_name', 'phone', 'cod_amount', 'pieces', 'address', 'notes', 'external_ref']) f[k].value = stop[k] ?? '';
    f.lat.value = stop.lat; f.lng.value = stop.lng;
    f.depends_on.value = stop.depends_on ?? '';
    $('linkStatus').innerHTML = `<span class="ok">📍 ${stop.lat.toFixed(5)}, ${stop.lng.toFixed(5)}</span>`;
    $('existingPhotos').innerHTML = stop.photos.map((p) => `<a href="${esc(p)}" target="_blank"><img src="${esc(p)}" alt=""></a>`).join('');
  } else {
    f.lat.value = ''; f.lng.value = '';
    $('existingPhotos').innerHTML = '';
  }
  $('stopDlg').showModal();
}

$('stopForm').maps_url.addEventListener('input', () => {
  const f = $('stopForm');
  f.lat.value = ''; f.lng.value = '';
  $('linkStatus').textContent = '';
});

$('checkLink').onclick = async () => {
  const f = $('stopForm');
  $('linkStatus').textContent = '⏳ بدوّر...';
  try {
    const r = await api('POST', '/api/parse-link', { url: f.maps_url.value });
    f.lat.value = r.lat; f.lng.value = r.lng;
    $('linkStatus').innerHTML = `<span class="ok">✅ لقيت المكان: ${r.lat.toFixed(5)}, ${r.lng.toFixed(5)}</span> <a target="_blank" href="https://www.google.com/maps?q=${r.lat},${r.lng}">شوفه</a>`;
  } catch (e) {
    $('linkStatus').innerHTML = `<span class="bad">❌ ${esc(e.message)}</span>`;
  }
};

$('cancelStop').onclick = () => $('stopDlg').close();

$('stopForm').onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target;
  $('formErr').textContent = '';
  $('saveStop').disabled = true;
  try {
    const fields = {
      type: f.type.value,
      customer_name: f.customer_name.value,
      phone: f.phone.value,
      cod_amount: f.cod_amount.value || 0,
      pieces: f.pieces.value || 0,
      address: f.address.value,
      notes: f.notes.value,
      external_ref: f.external_ref.value,
      date: f.date.value,
      driver_id: f.driver_id.value ? Number(f.driver_id.value) : null,
      depends_on: f.depends_on.value ? Number(f.depends_on.value) : null,
    };
    if (f.lat.value && f.lng.value) { fields.lat = f.lat.value; fields.lng = f.lng.value; }
    if (f.maps_url.value !== (st.editing?.maps_url ?? '')) fields.maps_url = f.maps_url.value;
    else if (!st.editing) fields.maps_url = f.maps_url.value;

    let saved;
    if (st.editing) {
      saved = await api('PATCH', `/api/stops/${st.editing.id}`, fields);
      if (f.photos.files.length) {
        const fd = new FormData();
        [...f.photos.files].forEach((p) => fd.append('photos', p));
        await api('POST', `/api/stops/${saved.id}/photos`, fd);
      }
    } else {
      const fd = new FormData();
      for (const [k, v] of Object.entries(fields)) if (v !== null && v !== undefined && v !== '') fd.append(k, v);
      [...f.photos.files].forEach((p) => fd.append('photos', p));
      saved = await api('POST', '/api/stops', fd);
    }
    $('stopDlg').close();
    toast('✅ اتحفظ');
    await loadStops();
    selectStop(saved.id);
  } catch (err) {
    $('formErr').textContent = err.message;
  } finally {
    $('saveStop').disabled = false;
  }
};

// ---------------- import ----------------
function parseRows(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rows = lines.map((l) => (l.includes('\t') ? l.split('\t') : l.split(',')).map((c) => c.trim().replace(/^"|"$/g, '')));
  if (rows.length && /النوع|type/i.test(rows[0][0])) rows.shift();
  return rows.map(([type, name, phone, link, cod, pieces, notes, ref]) => ({
    type: /استلام|pickup/i.test(type || '') ? 'pickup' : 'delivery',
    customer_name: name,
    phone,
    maps_url: link,
    cod_amount: Number(String(cod || '0').replace(/[^\d.]/g, '')) || 0,
    pieces: parseInt(pieces, 10) || 1,
    notes,
    external_ref: ref,
  }));
}

$('importBtn').onclick = () => { $('importResult').innerHTML = ''; $('importDlg').showModal(); };
$('cancelImport').onclick = () => $('importDlg').close();
$('importForm').onsubmit = async (e) => {
  e.preventDefault();
  const stops = parseRows($('importText').value).map((s) => ({ ...s, date: $('date').value, driver_id: currentDriverId() }));
  if (!stops.length) return;
  $('importResult').textContent = `⏳ برفع ${stops.length} طلب...`;
  let res;
  try { res = await api('POST', '/api/stops/bulk', { stops }); } catch (err) { res = err.data || { created: [], errors: [{ index: -1, error: err.message }] }; }
  $('importResult').innerHTML = `<div class="ok">✅ اترفع ${res.created.length}</div>` +
    res.errors.map((x) => `<div class="bad">❌ صف ${x.index + 1}: ${esc(x.error)}</div>`).join('');
  if (!res.errors.length) { $('importText').value = ''; setTimeout(() => $('importDlg').close(), 800); }
  loadStops();
};

// ---------------- route actions ----------------
$('optimize').onclick = async () => {
  const driverId = currentDriverId();
  if (!driverId) return;
  $('optimize').disabled = true;
  try {
    const r = await api('POST', '/api/routes/optimize', { driver_id: driverId, date: $('date').value });
    const o = r.optimization;
    toast(o.source === 'osrm' ? `✅ اترتب بالطرق الحقيقية (~${Math.round(o.cost / 60)} دقيقة)` : `✅ اترتب (~${o.cost.toFixed(1)} كم خط مستقيم)`, 4000);
    await loadStops();
  } catch (e) { toast(`⚠️ ${e.message}`); } finally { $('optimize').disabled = false; }
};
$('openGmaps').onclick = () => {
  if (st.route?.google_maps_url) window.open(st.route.google_maps_url, '_blank');
  else toast('مفيش طلبات مستنية');
};
$('newStop').onclick = () => openStopForm();
$('reload').onclick = () => loadStops();
$('date').onchange = loadStops;
$('driverFilter').onchange = loadStops;

// ---------------- boot ----------------
async function boot(today) {
  $('login').classList.add('hidden');
  $('main').classList.remove('hidden');
  $('appUrl').textContent = location.origin + '/';
  if (!map) initMap();
  if (!$('date').value) $('date').value = today;
  await loadDrivers();
  await loadStops();
  setInterval(() => { if (!document.querySelector('dialog[open]')) loadStops().catch(() => {}); }, 60000);
}

if (st.key) api('GET', '/api/me').then((me) => boot(me.today)).catch(showLogin);
else showLogin();
