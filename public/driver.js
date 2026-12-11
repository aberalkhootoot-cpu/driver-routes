'use strict';
/* تطبيق السواق: بسيط جدًا، كل حاجة بضغطة واحدة */

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => Number(n || 0).toLocaleString('en-US');
const money = (n) => `${num(Math.round(Number(n) || 0))} ج`;

const FAIL_REASONS = [
  ['📵', 'العميل مش بيرد'],
  ['📍', 'العنوان غلط'],
  ['🙅', 'العميل رفض الاستلام'],
  ['⏰', 'العميل أجّل'],
  ['🔒', 'المكان مقفول'],
];
const AVATAR_COLORS = [
  ['#6366f1', '#8b5cf6'], ['#0ea5e9', '#22d3ee'], ['#f43f5e', '#fb7185'], ['#10b981', '#34d399'],
  ['#f59e0b', '#fbbf24'], ['#8b5cf6', '#d946ef'], ['#14b8a6', '#2dd4bf'], ['#ef4444', '#f97316'],
];
const CHEERS = ['عاش يا بطل! 💪', 'تمام كده! 👏', 'جامد! 🔥', 'برافو عليك! ⭐', 'كمّل كده! 🚀'];

const state = {
  token: localStorage.getItem('drv_token'),
  driver: JSON.parse(localStorage.getItem('drv_info') || 'null'),
  countryCode: localStorage.getItem('drv_cc') || '20',
  route: null,
  selectedId: null,
  me: null,
};

let map, markersLayer, lineLayer, meMarker, didFit = false;

// ---------------- helpers ----------------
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
  t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), ms);
}

function vibrate(p) { try { navigator.vibrate?.(p); } catch { /* ignore */ } }

function avatarStyle(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const [a, b] = AVATAR_COLORS[h % AVATAR_COLORS.length];
  return `background:linear-gradient(135deg,${a},${b})`;
}
const initial = (name) => esc(String(name || '؟').trim().charAt(0));

function confetti(n = 60) {
  const colors = ['#22c55e', '#3b82f6', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4'];
  for (let i = 0; i < n; i++) {
    const c = document.createElement('div');
    c.className = 'confetti';
    c.style.left = `${Math.random() * 100}vw`;
    c.style.background = colors[i % colors.length];
    c.style.animationDuration = `${1.6 + Math.random() * 1.6}s`;
    c.style.animationDelay = `${Math.random() * 0.4}s`;
    c.style.transform = `rotate(${Math.random() * 360}deg)`;
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 3800);
  }
}

function celebrate(msg, fail = false) {
  const el = $('celebrate');
  el.querySelector('.burst').classList.toggle('fail', fail);
  el.querySelector('.check').textContent = fail ? '📝' : '✓';
  $('celebrateMsg').textContent = msg;
  el.classList.remove('hidden');
  vibrate(fail ? 60 : [40, 40, 80]);
  if (!fail) confetti(40);
  clearTimeout(celebrate.t);
  celebrate.t = setTimeout(() => el.classList.add('hidden'), 1300);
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
    vibrate(120);
  }
}

function logout() {
  localStorage.removeItem('drv_token');
  state.token = null;
  showLogin();
}

// ---------------- map ----------------
function sheetHeight() { return $('card').offsetHeight || 330; }

function initMap() {
  if (map) return;
  map = L.map('map', { zoomControl: false }).setView([30.0444, 31.2357], 11);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
    maxZoom: 20, subdomains: 'abcd', attribution: '© OpenStreetMap © CARTO',
  }).addTo(map);
  lineLayer = L.layerGroup().addTo(map);
  markersLayer = L.layerGroup().addTo(map);

  new ResizeObserver(() => document.documentElement.style.setProperty('--sheet-h', `${sheetHeight()}px`)).observe($('card'));

  if ('geolocation' in navigator) {
    navigator.geolocation.watchPosition(
      (p) => {
        state.me = { lat: p.coords.latitude, lng: p.coords.longitude };
        const icon = L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [22, 22], iconAnchor: [11, 11] });
        if (!meMarker) meMarker = L.marker([state.me.lat, state.me.lng], { icon, interactive: false, zIndexOffset: -100 }).addTo(map);
        else meMarker.setLatLng([state.me.lat, state.me.lng]);
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 15000 },
    );
  }
}

function gradOf(s) {
  if (s.status === 'done') return 'g-done';
  if (s.status === 'failed') return 'g-failed';
  return s.type === 'pickup' ? 'g-pickup' : 'g-delivery';
}
const RING = { 'g-done': '#22c55e', 'g-failed': '#ef4444', 'g-pickup': '#a855f7', 'g-delivery': '#3b82f6' };

function drawMap() {
  markersLayer.clearLayers();
  lineLayer.clearLayers();
  const stops = state.route?.stops || [];
  stops.forEach((s, i) => {
    const g = gradOf(s);
    const fin = s.status !== 'pending';
    const sel = s.id === state.selectedId;
    const label = s.status === 'done' ? '✓' : s.status === 'failed' ? '✗' : (s.seq || i + 1);
    const moneyBadge = s.has_cod && !fin ? '<span class="money">💵</span>' : '';
    const icon = L.divIcon({
      className: '',
      html: `<div class="mk${sel ? ' sel' : ''}${fin && !sel ? ' fin' : ''}" style="color:${RING[g]};animation-delay:${Math.min(i * 40, 600)}ms"><div class="b ${g}">${label}</div>${moneyBadge}</div>`,
      iconSize: [42, 52], iconAnchor: [21, 50],
    });
    L.marker([s.lat, s.lng], { icon, zIndexOffset: sel ? 1000 : fin ? 0 : 200 })
      .on('click', () => { vibrate(15); select(s.id, false); })
      .addTo(markersLayer);
  });
  const pending = stops.filter((s) => s.status === 'pending').map((s) => [s.lat, s.lng]);
  if (pending.length > 1) {
    L.polyline(pending, { color: '#fff', weight: 9, opacity: 0.9 }).addTo(lineLayer);
    L.polyline(pending, { color: '#4f46e5', weight: 5, opacity: 0.85, dashArray: '1 10', lineCap: 'round' }).addTo(lineLayer);
  }
  if (!didFit && stops.length) {
    fitAll();
    didFit = true;
  }
}

function fitAll() {
  const stops = state.route?.stops || [];
  if (!stops.length) return;
  map.fitBounds(L.latLngBounds(stops.map((s) => [s.lat, s.lng])), {
    paddingTopLeft: [30, 150], paddingBottomRight: [30, sheetHeight() + 30], maxZoom: 15,
  });
}

function panToStop(s) {
  // نخلي النقطة في النص فوق الكارت
  const z = Math.max(map.getZoom(), 14);
  const pt = map.project([s.lat, s.lng], z).add([0, (sheetHeight() - 160) / 2]);
  map.flyTo(map.unproject(pt, z), z, { duration: 0.6 });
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
  const name = state.driver?.name || '';
  const h = new Date().getHours();
  $('hi').textContent = `${h < 12 ? 'صباح الخير' : 'مساء الخير'} يا ${name.split(' ')[0]} 👋`;
  $('today').textContent = new Date().toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' });
  $('avatar').textContent = name.trim().charAt(0) || '🙂';
  const sm = state.route?.summary;
  if (!sm) return;
  const finished = sm.done + sm.failed;
  const pct = sm.total ? Math.round((finished / sm.total) * 100) : 0;
  $('fill').style.width = `${pct}%`;
  $('pct').textContent = `${pct}%`;
  $('cntChip').textContent = `📦 ${num(finished)}/${num(sm.total)}`;
  $('cashChip').textContent = `💵 ${money(sm.cod_collected)}`;
  $('cashChip').classList.toggle('hidden', !sm.cod_expected);
}

function animateCard() {
  const c = $('card');
  c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');
}

function renderCard() {
  const card = $('card');
  const stops = state.route?.stops || [];
  const s = currentStop();
  animateCard();

  if (!stops.length) {
    card.innerHTML = `<div class="empty"><div class="big">☕</div><h2>مفيش طلبات النهارده</h2><p>اضغط 🔄 فوق عشان تحدّث</p></div>`;
    return;
  }
  if (!s) {
    const sm = state.route.summary;
    card.innerHTML = `
      <div class="finished">
        <div class="trophy">🏆</div>
        <h2>خلصت كل الطلبات! عاش 🎉</h2>
        <div class="stats">
          <div><b>${num(sm.total)}</b>طلب</div>
          <div><b style="color:var(--done)">${num(sm.done)}</b>تم</div>
          <div><b style="color:var(--failed)">${num(sm.failed)}</b>مشكلة</div>
        </div>
        ${sm.cod_expected ? `<div class="money">💵 المفروض معاك ${money(sm.cod_collected)}</div>` : ''}
        <button class="review" id="review">📋 راجع الطلبات</button>
      </div>`;
    $('review').onclick = () => select(stops[0].id);
    return;
  }

  const isPickup = s.type === 'pickup';
  const g = gradOf(s);
  const typeG = isPickup ? 'g-pickup' : 'g-delivery';
  const kindText = isPickup ? '📥 استلام من العميل' : '📦 تسليم للعميل';
  const stateText = s.status === 'done' ? '✅ تم' : s.status === 'failed' ? '❌ مشكلة' : '';
  const wa = phoneIntl(s.phone);
  const idx = stops.indexOf(s);

  const acts = s.status === 'pending'
    ? `<button class="ok" data-act="done">✅ ${isPickup ? 'تم الاستلام' : 'تم التسليم'}</button>
       <button class="bad" data-act="fail"><span class="ic">⚠️</span>مشكلة</button>`
    : `<div class="status-box" style="background:${s.status === 'done' ? '#dcfce7;color:#15803d' : '#fee2e2;color:#b91c1c'}">
         ${s.status === 'done' ? `✅ تم${s.collected_amount ? ` — استلمت ${money(s.collected_amount)}` : ''}` : `❌ ${esc(s.fail_reason)}`}
       </div>
       <button class="undo" data-act="undo">↩️ رجّعه تاني</button>`;

  card.innerHTML = `
    <div class="head">
      <div class="num ${g}">${num(s.seq || idx + 1)}</div>
      <div class="kind ${s.status === 'pending' ? typeG : g}">${kindText}${stateText ? `<span class="state">${stateText}</span>` : ''}</div>
    </div>
    <div class="cust">
      <div class="ava" style="${avatarStyle(s.customer_name)}">${initial(s.customer_name)}</div>
      <div><div class="nm">${esc(s.customer_name)}</div>${s.address ? `<div class="ad">📍 ${esc(s.address)}</div>` : ''}</div>
    </div>
    <div class="facts">
      ${s.has_cod
        ? `<div class="fact cash"><span class="lbl">💵 ${isPickup ? 'فلوس مع الطلب' : 'حصّل من العميل'}</span><span class="val">${money(s.cod_amount)}</span></div>`
        : `<div class="fact paid"><span class="lbl">💳 الدفع</span><span class="val" style="font-size:22px">مفيش تحصيل ✓</span></div>`}
      <div class="fact pcs"><span class="lbl">🧺 عدد القطع</span><span class="val">${num(s.pieces)}</span></div>
    </div>
    ${s.notes ? `<div class="notes">📝 ${esc(s.notes)}</div>` : ''}
    ${s.photos.length ? `<div class="photos">${s.photos.map((p) => `<img src="${esc(p)}" data-view="${esc(p)}" alt="">`).join('')}</div>` : ''}
    <div class="quick">
      ${s.phone ? `<a class="q call" href="tel:${esc(s.phone)}"><span class="ic">📞</span>اتصال</a>` : '<span></span>'}
      ${wa ? `<a class="q wa" href="https://wa.me/${wa}" target="_blank" rel="noopener"><span class="ic">💬</span>واتساب</a>` : '<span></span>'}
      <a class="q go" href="${esc(s.nav_url)}" target="_blank" rel="noopener"><span class="ic">🧭</span>روح</a>
    </div>
    <div class="main-acts">${acts}</div>
    <div class="nav">
      <button data-nav="prev" ${idx === 0 ? 'disabled' : ''} aria-label="اللي قبله">→</button>
      <div class="step">طلب ${num(idx + 1)} من ${num(stops.length)}
        <div class="dots">${stops.map((x) => `<i class="${x.id === s.id ? 'c' : x.status === 'done' ? 'd' : x.status === 'failed' ? 'f' : ''}"></i>`).join('')}</div>
      </div>
      <button data-nav="next" ${idx === stops.length - 1 ? 'disabled' : ''} aria-label="اللي بعده">←</button>
    </div>`;

  card.querySelectorAll('[data-view]').forEach((img) => (img.onclick = () => viewPhoto(img.dataset.view)));
  card.querySelector('[data-nav=prev]').onclick = () => stops[idx - 1] && select(stops[idx - 1].id);
  card.querySelector('[data-nav=next]').onclick = () => stops[idx + 1] && select(stops[idx + 1].id);
  const btn = (a) => card.querySelector(`[data-act=${a}]`);
  if (btn('done')) btn('done').onclick = () => openDone(s);
  if (btn('fail')) btn('fail').onclick = () => openFail(s);
  if (btn('undo')) btn('undo').onclick = () => act(() => api('POST', `/api/driver/stops/${s.id}/undo`), () => toast('↩️ رجع تاني'), s.id);
  card.scrollTop = 0;
}

function select(id, pan = true) {
  state.selectedId = id;
  drawMap();
  renderCard();
  const s = currentStop();
  if (s && pan) panToStop(s);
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
    <span id="camLabel">📷 صوّر الطلب (اختياري)</span></label>`;
}
function bindPhotoPicker() {
  const input = $('proof');
  input.onchange = () => {
    const f = input.files[0];
    if (f) $('camLabel').innerHTML = `<img src="${URL.createObjectURL(f)}" alt=""> ✅ الصورة جاهزة`;
  };
}

function openDone(s) {
  const isPickup = s.type === 'pickup';
  openModal(`
    <h2>${isPickup ? '📥 تم الاستلام' : '📦 تم التسليم'}؟</h2>
    <div class="cust" style="margin-top:0">
      <div class="ava" style="${avatarStyle(s.customer_name)}">${initial(s.customer_name)}</div>
      <div class="nm">${esc(s.customer_name)}</div>
    </div>
    ${s.has_cod ? `<div class="amount-lbl">💵 استلمت كام فلوس؟</div>
      <input class="amount" type="number" id="amount" inputmode="decimal" value="${s.cod_amount}">` : ''}
    ${photoPicker()}
    <button class="confirm" id="confirmDone">✅ أيوه، تم</button>
    <button class="cancel" id="cancel">رجوع</button>`);
  bindPhotoPicker();
  $('cancel').onclick = closeModal;
  $('confirmDone').onclick = () => {
    const fd = new FormData();
    if (s.has_cod) fd.append('collected_amount', $('amount').value);
    if ($('proof').files[0]) fd.append('proof', $('proof').files[0]);
    closeModal();
    act(
      () => api('POST', `/api/driver/stops/${s.id}/done`, fd),
      () => celebrate(CHEERS[Math.floor(Math.random() * CHEERS.length)]),
      null,
    );
  };
}

function openFail(s) {
  openModal(`
    <h2>⚠️ إيه اللي حصل؟</h2>
    <div class="reasons">
      ${FAIL_REASONS.map(([ic, r]) => `<button class="reason" data-r="${esc(r)}"><span class="ic">${ic}</span>${esc(r)}</button>`).join('')}
      <button class="reason" data-r="other"><span class="ic">✏️</span>سبب تاني</button>
    </div>
    ${photoPicker()}
    <button class="cancel" id="cancel">رجوع</button>`);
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
      fd.append('reason', reason);
      if ($('proof').files[0]) fd.append('proof', $('proof').files[0]);
      closeModal();
      act(() => api('POST', `/api/driver/stops/${s.id}/failed`, fd), () => celebrate('اتسجل، كمّل اللي بعده 👍', true), null);
    };
  });
}

async function act(fn, onOk, keepId) {
  try {
    await fn();
    onOk();
    const wasAllDone = !firstPendingId();
    await load(keepId);
    if (!wasAllDone && !firstPendingId() && state.route.stops.length) setTimeout(() => confetti(120), 500);
  } catch (e) {
    toast(`⚠️ ${e.message}`, 4000);
    vibrate(150);
  }
}

function viewPhoto(src) {
  const v = $('viewer');
  v.querySelector('img').src = src;
  v.classList.remove('hidden');
  v.onclick = () => v.classList.add('hidden');
}

// ---------------- load ----------------
// selectId: رقم = اختاره | null = أول طلب مستني | undefined = خليك على نفس الطلب لو لسه مستني
async function load(selectId) {
  const route = await api('GET', '/api/driver/route');
  state.route = route;
  if (route.country_code) state.countryCode = route.country_code;
  const cur = route.stops.find((s) => s.id === state.selectedId);
  if (selectId) state.selectedId = selectId;
  else if (selectId === undefined && cur?.status === 'pending') { /* keep */ }
  else state.selectedId = firstPendingId();
  renderHeader();
  drawMap();
  renderCard();
  const s = currentStop();
  if (s && didFit) panToStop(s);
}

async function optimizeFromHere() {
  if (!state.me) {
    toast('📍 شغّل الـ GPS واستنى ثانية', 3500);
    return;
  }
  if (!confirm('أرتّب الطلبات الباقية من مكانك دلوقتي؟')) return;
  try {
    await api('POST', '/api/driver/route/optimize', state.me);
    toast('✨ اترتبت من مكانك');
    didFit = false;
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
  start.timer = setInterval(() => {
    if (document.visibilityState === 'visible' && $('modal').classList.contains('hidden')) load().catch(() => {});
  }, 60000);
}

$('loginBtn').onclick = doLogin;
$('pin').addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });
$('refresh').onclick = () => {
  const r = $('refresh');
  r.classList.remove('spin'); void r.offsetWidth; r.classList.add('spin');
  load().then(() => toast('🔄 اتحدثت')).catch((e) => toast(`⚠️ ${e.message}`));
};
$('refresh').oncontextmenu = (e) => { e.preventDefault(); if (confirm('تسجيل خروج؟')) logout(); };
$('avatar').onclick = () => { if (confirm('تسجيل خروج؟')) logout(); };
$('locate').onclick = optimizeFromHere;

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

if (state.token) start(); else showLogin();
