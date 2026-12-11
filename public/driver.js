'use strict';
/* تطبيق السواق: بسيط جدًا، كل حاجة بضغطة واحدة */

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => `${Math.round(Number(n) || 0).toLocaleString('en-US')} ج`;
const num = (n) => Number(n || 0).toLocaleString('en-US');

const FAIL_REASONS = [
  '📵 العميل مش بيرد',
  '📍 العنوان غلط',
  '🙅 العميل رفض الاستلام',
  '⏰ العميل أجّل لميعاد تاني',
  '🔒 المكان مقفول',
];

const state = {
  token: localStorage.getItem('drv_token'),
  driver: JSON.parse(localStorage.getItem('drv_info') || 'null'),
  countryCode: localStorage.getItem('drv_cc') || '20',
  route: null,
  selectedId: null,
  me: null,
};

let map, markersLayer, lineLayer, meMarker, didFit = false;

// ---------------- API ----------------
async function api(method, url, body) {
  const opts = { method, headers: { Authorization: `Bearer ${state.token}` } };
  if (body instanceof FormData) opts.body = body;
  else if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(url, opts);
  if (res.status === 401 && url !== '/api/driver/login') { logout(); throw new Error('سجّل دخول تاني'); }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || 'حصلت مشكلة، جرّب تاني');
  return data;
}

function toast(msg, ms = 2500) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), ms);
}

// ---------------- login ----------------
function showLogin() {
  $('app').classList.add('hidden');
  $('login').classList.remove('hidden');
}

async function doLogin() {
  $('loginErr').textContent = '';
  try {
    const data = await api('POST', '/api/driver/login', { phone: $('phone').value, pin: $('pin').value });
    state.token = data.token;
    state.driver = data.driver;
    state.countryCode = data.country_code || '20';
    localStorage.setItem('drv_token', data.token);
    localStorage.setItem('drv_info', JSON.stringify(data.driver));
    localStorage.setItem('drv_cc', state.countryCode);
    start();
  } catch (e) {
    $('loginErr').textContent = e.message;
  }
}

function logout() {
  localStorage.removeItem('drv_token');
  state.token = null;
  showLogin();
}

// ---------------- map ----------------
function initMap() {
  if (map) return;
  map = L.map('map', { zoomControl: false, attributionControl: true }).setView([30.0444, 31.2357], 11);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '© OpenStreetMap',
  }).addTo(map);
  L.control.zoom({ position: 'bottomleft' }).addTo(map);
  lineLayer = L.layerGroup().addTo(map);
  markersLayer = L.layerGroup().addTo(map);

  if ('geolocation' in navigator) {
    navigator.geolocation.watchPosition(
      (p) => {
        state.me = { lat: p.coords.latitude, lng: p.coords.longitude };
        const icon = L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [20, 20], iconAnchor: [10, 10] });
        if (!meMarker) meMarker = L.marker([state.me.lat, state.me.lng], { icon, interactive: false, zIndexOffset: -100 }).addTo(map);
        else meMarker.setLatLng([state.me.lat, state.me.lng]);
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 15000 },
    );
  }
}

function colorOf(s) {
  if (s.status === 'done') return 'var(--done)';
  if (s.status === 'failed') return 'var(--failed)';
  return s.type === 'pickup' ? 'var(--pickup)' : 'var(--deliver)';
}

function drawMap() {
  markersLayer.clearLayers();
  lineLayer.clearLayers();
  const stops = state.route?.stops || [];
  stops.forEach((s, i) => {
    const label = s.status === 'done' ? '✓' : s.status === 'failed' ? '✗' : (s.seq || i + 1);
    const sel = s.id === state.selectedId ? ' sel' : '';
    const moneyBadge = s.has_cod && s.status === 'pending' ? '<span class="money">💵</span>' : '';
    const icon = L.divIcon({
      className: '',
      html: `<div class="pin${sel}" style="background:${colorOf(s)}">${moneyBadge}${label}</div>`,
      iconSize: [38, 38], iconAnchor: [19, 19],
    });
    L.marker([s.lat, s.lng], { icon, zIndexOffset: sel ? 1000 : s.status === 'pending' ? 100 : 0 })
      .on('click', () => select(s.id, false))
      .addTo(markersLayer);
  });
  const pending = stops.filter((s) => s.status === 'pending').map((s) => [s.lat, s.lng]);
  if (pending.length > 1) L.polyline(pending, { color: '#0d47a1', weight: 4, opacity: 0.6, dashArray: '8 8' }).addTo(lineLayer);

  if (!didFit && stops.length) {
    map.fitBounds(L.latLngBounds(stops.map((s) => [s.lat, s.lng])).pad(0.2));
    didFit = true;
  }
}

// ---------------- card ----------------
function currentStop() {
  return state.route?.stops.find((s) => s.id === state.selectedId) || null;
}

function phoneIntl(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith(state.countryCode)) return d;
  if (d.startsWith('0')) d = d.slice(1);
  return state.countryCode + d;
}

function renderHeader() {
  const sm = state.route?.summary;
  $('who').textContent = `👋 ${state.driver?.name || ''}`;
  if (!sm) return;
  $('progress').textContent = `✅ ${num(sm.done + sm.failed)} / ${num(sm.total)}`;
  $('cash').textContent = `💵 ${money(sm.cod_collected)}`;
  $('cash').classList.toggle('hidden', !sm.cod_expected);
}

function renderCard() {
  const card = $('card');
  const stops = state.route?.stops || [];
  const s = currentStop();

  if (!stops.length) {
    card.innerHTML = '<div class="finished">مفيش طلبات النهارده 👌<div class="sum" style="color:#546e7a">اسحب لتحت أو اضغط 🔄 للتحديث</div></div>';
    return;
  }
  if (!s) {
    const sm = state.route.summary;
    card.innerHTML = `<div class="finished">🎉 خلصت كل الطلبات!
      ${sm.cod_expected ? `<div class="sum">💵 المفروض معاك: ${money(sm.cod_collected)}</div>` : ''}
      <div class="sum" style="color:#546e7a">✅ ${num(sm.done)} تم &nbsp;&nbsp; ❌ ${num(sm.failed)} مشكلة</div></div>
      <div class="nav"><button data-nav="first">📋 راجع الطلبات</button></div>`;
    card.querySelector('[data-nav]').onclick = () => select(stops[0].id);
    return;
  }

  const isPickup = s.type === 'pickup';
  const kindColor = isPickup ? 'var(--pickup)' : 'var(--deliver)';
  const kindText = isPickup ? '📥 استلام من العميل' : '📦 تسليم للعميل';
  const stateText = s.status === 'done' ? '✅ تم' : s.status === 'failed' ? '❌ مشكلة' : '';
  const wa = phoneIntl(s.phone);
  const idx = stops.indexOf(s);

  let actions;
  if (s.status === 'pending') {
    actions = `
      <div class="row">
        <button class="act ok" data-act="done"><span class="ic">✅</span>${isPickup ? 'تم الاستلام' : 'تم التسليم'}</button>
        <button class="act bad" data-act="fail"><span class="ic">❌</span>مشكلة</button>
      </div>`;
  } else {
    actions = `
      <div class="notes" style="background:${s.status === 'done' ? '#e8f5e9' : '#ffebee'}">
        ${s.status === 'done' ? `✅ تم${s.collected_amount ? ` — استلمت ${money(s.collected_amount)}` : ''}` : `❌ ${esc(s.fail_reason)}`}
      </div>
      <div class="row"><button class="act undo" data-act="undo"><span class="ic">↩️</span>رجّعه تاني</button></div>`;
  }

  card.innerHTML = `
    <div class="kind" style="background:${s.status === 'pending' ? kindColor : colorOf(s)}">
      <span class="num" style="color:${kindColor}">${num(s.seq || idx + 1)}</span>
      <span>${kindText}</span>
      ${stateText ? `<span class="state">${stateText}</span>` : ''}
    </div>
    <div class="name">${esc(s.customer_name)}</div>
    ${s.address ? `<div class="addr">📍 ${esc(s.address)}</div>` : ''}
    <div class="facts">
      ${s.has_cod
        ? `<div class="fact cash">💵 ${isPickup ? 'فلوس' : 'حصّل'} ${money(s.cod_amount)}</div>`
        : `<div class="fact paid">✅ مفيش تحصيل</div>`}
      <div class="fact pcs">🧺 ${num(s.pieces)} قطعة</div>
    </div>
    ${s.notes ? `<div class="notes">📝 ${esc(s.notes)}</div>` : ''}
    ${s.photos.length ? `<div class="photos">${s.photos.map((p) => `<img src="${esc(p)}" data-view="${esc(p)}" alt="">`).join('')}</div>` : ''}
    <div class="row">
      ${s.phone ? `<a class="act call" href="tel:${esc(s.phone)}"><span class="ic">📞</span>اتصال</a>` : ''}
      ${wa ? `<a class="act wa" href="https://wa.me/${wa}" target="_blank" rel="noopener"><span class="ic">💬</span>واتساب</a>` : ''}
      <a class="act go" href="${esc(s.nav_url)}" target="_blank" rel="noopener"><span class="ic">🧭</span>روح</a>
    </div>
    ${actions}
    <div class="nav">
      <button data-nav="prev" ${idx === 0 ? 'disabled style="opacity:.4"' : ''}>➡️ اللي قبله</button>
      <button data-nav="next" ${idx === stops.length - 1 ? 'disabled style="opacity:.4"' : ''}>اللي بعده ⬅️</button>
    </div>`;

  card.querySelectorAll('[data-view]').forEach((img) => (img.onclick = () => viewPhoto(img.dataset.view)));
  card.querySelector('[data-nav=prev]').onclick = () => stops[idx - 1] && select(stops[idx - 1].id);
  card.querySelector('[data-nav=next]').onclick = () => stops[idx + 1] && select(stops[idx + 1].id);
  const btn = (a) => card.querySelector(`[data-act=${a}]`);
  if (btn('done')) btn('done').onclick = () => openDone(s);
  if (btn('fail')) btn('fail').onclick = () => openFail(s);
  if (btn('undo')) btn('undo').onclick = () => act(() => api('POST', `/api/driver/stops/${s.id}/undo`), '↩️ رجع تاني', s.id);
  card.scrollTop = 0;
}

function select(id, pan = true) {
  state.selectedId = id;
  drawMap();
  renderCard();
  const s = currentStop();
  if (s && pan) map.panTo([s.lat, s.lng]);
}

function firstPendingId() {
  return state.route?.stops.find((s) => s.status === 'pending')?.id ?? null;
}

// ---------------- actions ----------------
function openModal(html) {
  $('sheet').innerHTML = html;
  $('modal').classList.remove('hidden');
}
function closeModal() { $('modal').classList.add('hidden'); }
$('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });

function photoPicker() {
  return `<label class="cam"><input type="file" accept="image/*" capture="environment" id="proof" hidden>
    <span id="camLabel">📷 صوّر (اختياري)</span></label>`;
}
function bindPhotoPicker() {
  const input = $('proof');
  input.onchange = () => {
    const f = input.files[0];
    if (f) $('camLabel').innerHTML = `<img src="${URL.createObjectURL(f)}" alt=""> ✅ تمام`;
  };
}

function openDone(s) {
  const isPickup = s.type === 'pickup';
  openModal(`
    <h2>${isPickup ? '✅ تم الاستلام' : '✅ تم التسليم'} — ${esc(s.customer_name)}</h2>
    ${s.has_cod ? `<div style="font-size:22px;font-weight:800;margin-bottom:8px">💵 استلمت كام؟</div>
      <input type="number" id="amount" inputmode="decimal" value="${s.cod_amount}">` : ''}
    ${photoPicker()}
    <button class="big-btn" style="background:var(--done)" id="confirmDone">تأكيد ✅</button>
    <button class="opt" style="text-align:center;margin-top:10px" id="cancel">رجوع</button>`);
  bindPhotoPicker();
  $('cancel').onclick = closeModal;
  $('confirmDone').onclick = () => {
    const fd = new FormData();
    if (s.has_cod) fd.append('collected_amount', $('amount').value);
    if ($('proof').files[0]) fd.append('proof', $('proof').files[0]);
    closeModal();
    act(() => api('POST', `/api/driver/stops/${s.id}/done`, fd), '✅ تمام', null);
  };
}

function openFail(s) {
  openModal(`
    <h2>❌ إيه المشكلة؟</h2>
    ${FAIL_REASONS.map((r) => `<button class="opt" data-r="${esc(r)}">${esc(r)}</button>`).join('')}
    <button class="opt" data-r="other">✏️ سبب تاني</button>
    ${photoPicker()}
    <button class="opt" style="text-align:center" id="cancel">رجوع</button>`);
  bindPhotoPicker();
  $('cancel').onclick = closeModal;
  $('sheet').querySelectorAll('[data-r]').forEach((b) => {
    b.onclick = () => {
      let reason = b.dataset.r;
      if (reason === 'other') {
        reason = prompt('اكتب السبب');
        if (!reason) return;
      }
      const fd = new FormData();
      fd.append('reason', reason.replace(/^\S+\s/, ''));
      if ($('proof').files[0]) fd.append('proof', $('proof').files[0]);
      closeModal();
      act(() => api('POST', `/api/driver/stops/${s.id}/failed`, fd), '📝 اتسجل', null);
    };
  });
}

async function act(fn, okMsg, keepId) {
  try {
    await fn();
    toast(okMsg);
    await load(keepId ?? undefined);
  } catch (e) {
    toast(`⚠️ ${e.message}`, 4000);
  }
}

function viewPhoto(src) {
  const v = $('viewer');
  v.querySelector('img').src = src;
  v.classList.remove('hidden');
  v.onclick = () => v.classList.add('hidden');
}

// ---------------- load ----------------
async function load(selectId) {
  const route = await api('GET', '/api/driver/route');
  state.route = route;
  if (route.country_code) state.countryCode = route.country_code;
  const stillThere = route.stops.some((s) => s.id === state.selectedId);
  if (selectId !== undefined && selectId !== null) state.selectedId = selectId;
  else if (selectId === undefined && stillThere && currentStop()?.status === 'pending') { /* keep */ }
  else state.selectedId = firstPendingId();
  renderHeader();
  drawMap();
  renderCard();
  const s = currentStop();
  if (s && didFit) map.panTo([s.lat, s.lng]);
}

async function optimizeFromHere() {
  if (!state.me) {
    toast('📍 شغّل الـ GPS واستنى ثانية', 3500);
    return;
  }
  if (!confirm('أرتّب الطلبات الباقية من مكانك دلوقتي؟')) return;
  try {
    await api('POST', '/api/driver/route/optimize', state.me);
    toast('✅ اترتبت');
    await load(null);
  } catch (e) { toast(`⚠️ ${e.message}`, 4000); }
}

function start() {
  $('login').classList.add('hidden');
  $('app').classList.remove('hidden');
  initMap();
  setTimeout(() => map.invalidateSize(), 50);
  load(null).catch((e) => toast(`⚠️ ${e.message}`, 4000));
  clearInterval(start.timer);
  start.timer = setInterval(() => { if (document.visibilityState === 'visible' && $('modal').classList.contains('hidden')) load().catch(() => {}); }, 60000);
}

$('loginBtn').onclick = doLogin;
$('pin').addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });
$('refresh').onclick = () => load().then(() => toast('🔄 اتحدثت')).catch((e) => toast(`⚠️ ${e.message}`));
$('refresh').oncontextmenu = (e) => { e.preventDefault(); if (confirm('تسجيل خروج؟')) logout(); };
$('locate').onclick = optimizeFromHere;

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

if (state.token) start(); else showLogin();
