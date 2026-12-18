'use strict';
/* تطبيق السواق: بسيط، أيقونات واضحة، 3 لغات */

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (v) => `<span class="n">${fmtNum(v)}</span>`;
const m = (v) => `<span class="n">${esc(fmtMoney(v))}</span>`;

const REASONS = [
  ['no_answer', 'phone-off'], ['wrong_address', 'map-pin-off'], ['refused', 'user-x'],
  ['postponed', 'clock'], ['closed', 'lock'], ['other', 'pencil'],
];

const state = {
  token: localStorage.getItem('drv_token'),
  driver: JSON.parse(localStorage.getItem('drv_info') || 'null'),
  countryCode: localStorage.getItem('drv_cc') || '971',
  route: null,
  offline: false,
  selectedId: null,
  me: null,
  pendingActions: [],
  photos: {}, // stopId -> File (صورة الإثبات قبل التسليم)
};

let map, didFit = false, routeLoadVersion = 0;

// ================= helpers =================
async function api(method, url, body, signal) {
  const opts = { method, signal, headers: { ...langHeaders(), Authorization: `Bearer ${state.token}` } };
  if (body instanceof FormData) opts.body = body;
  else if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(url, opts);
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (res.status === 401 && url !== '/api/driver/login') { logout(); throw new Error(data?.error || 'Login'); }
  if (!res.ok) {
    const error = new Error(data?.error || 'Error');
    error.status = res.status;
    throw error;
  }
  return data;
}

function toast(msg, ms = 2500) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.add('hidden'), ms);
}

function vibrate(p) { try { navigator.vibrate?.(p); } catch { /* ignore */ } }

function confetti(count = 60) {
  const colors = ['#22c55e', '#3b82f6', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4'];
  for (let i = 0; i < count; i++) {
    const c = document.createElement('div');
    c.className = 'confetti';
    c.style.left = `${Math.random() * 100}vw`;
    c.style.background = colors[i % colors.length];
    c.style.animationDuration = `${1.6 + Math.random() * 1.6}s`;
    c.style.animationDelay = `${Math.random() * 0.4}s`;
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 3800);
  }
}

function celebrate(msg, fail = false) {
  const el = $('celebrate');
  el.querySelector('.burst').classList.toggle('fail', fail);
  $('celebrateIc').innerHTML = icon(fail ? 'notebook-pen' : 'check');
  $('celebrateMsg').textContent = msg;
  el.classList.remove('hidden');
  vibrate(fail ? 60 : [40, 40, 80]);
  if (!fail) confetti(40);
  clearTimeout(celebrate.t);
  celebrate.t = setTimeout(() => el.classList.add('hidden'), 1300);
}

function phoneIntl(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith(state.countryCode)) return d;
  if (d.startsWith('0')) d = d.slice(1);
  return state.countryCode + d;
}

// ================= language =================
function langPills(container, onPick) {
  container.innerHTML = Object.entries(LANG_INFO)
    .map(([k, v]) => `<button data-l="${k}" lang="${k}" class="${k === LANG ? 'on' : ''}">${v.name}</button>`).join('');
  container.querySelectorAll('[data-l]').forEach((b) => (b.onclick = () => onPick(b.dataset.l)));
}

function openLangSheet() {
  openModal(`<h2>${icon('languages')} ${esc(t('language'))}</h2>
    ${Object.entries(LANG_INFO).map(([k, v]) => `<button class="lang-opt ${k === LANG ? 'on' : ''}" data-l="${k}" lang="${k}" dir="${v.dir}"><span>${v.name}</span>${k === LANG ? icon('circle-check') : ''}</button>`).join('')}`);
  $('sheet').querySelectorAll('[data-l]').forEach((b) => (b.onclick = () => { closeModal(); setLang(b.dataset.l); }));
}

document.addEventListener('langchange', () => {
  renderStatic();
  renderOutbox();
  if (state.route) { renderHeader(); drawMap(); renderCard(); }
});

function renderStatic() {
  applyI18n();
  renderDriverTracking();
  langPills($('loginLangs'), (l) => setLang(l));
  $('logo').innerHTML = icon('truck');
  $('fiPhone').innerHTML = icon('smartphone');
  $('fiPin').innerHTML = icon('key-round');
  $('startIc').innerHTML = icon(LANG_INFO[LANG].dir === 'rtl' ? 'chevron-left' : 'chevron-right');
  $('langBtn').innerHTML = `${icon('languages')}<small>${LANG.toUpperCase()}</small>`;
  $('refresh').innerHTML = icon('refresh-cw');
  $('locate').innerHTML = icon('route');
}

// ================= login =================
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
    state.countryCode = data.country_code || '971';
    setCurrency(data.currency);
    localStorage.setItem('drv_token', data.token);
    localStorage.setItem('drv_info', JSON.stringify(data.driver));
    localStorage.setItem('drv_cc', state.countryCode);
    // أول مرة: لغة السواق اللي حددها الأوبريشن
    if (!localStorage.getItem('lang_chosen') && data.driver.lang && data.driver.lang !== LANG) setLang(data.driver.lang);
    start();
  } catch (e) {
    $('loginErr').textContent = e.message;
    vibrate(120);
  }
}

function logout() {
  sendTrackingCommand('stop');
  routeLoadVersion++;
  const driverId = state.driver?.id;
  if (driverId) void driverOutbox.removeRoute(driverId).catch(() => {});
  localStorage.removeItem('drv_token');
  localStorage.removeItem('drv_info');
  state.driver = null;
  state.offline = false;
  state.token = null;
  state.pendingActions = [];
  state.route = null;
  state.photos = {};
  didFit = false;
  if (map) drawMap();
  showLogin();
}

// ================= map =================
const sheetHeight = () => $('card').offsetHeight || 360;

function initMap() {
  if (map) return;
  map = createRouteMap($('map'), { driver: true, sheetHeight });
  new ResizeObserver(() => document.documentElement.style.setProperty('--sheet-h', `${sheetHeight()}px`)).observe($('card'));

  if ('geolocation' in navigator) {
    navigator.geolocation.watchPosition((p) => {
      state.me = { lat: p.coords.latitude, lng: p.coords.longitude };
      map.locate(state.me);
    }, () => {}, { enableHighAccuracy: true, maximumAge: 15000 });
  }
}

const COLORS = { delivery: '#2563eb', pickup: '#7c3aed', done: '#16a34a', failed: '#dc2626' };
const keyOf = (s) => (s.status === 'pending' ? s.type : s.status);

function drawMap() {
  const stops = state.route?.stops || [];
  const markers = stops.map((s, i) => {
    const color = COLORS[keyOf(s)];
    const finished = s.status !== 'pending';
    const selected = s.id === state.selectedId;
    const label = s.status === 'done' ? icon('check') : s.status === 'failed' ? icon('x') : (s.seq || i + 1);
    const cash = s.has_cod && !finished ? `<span class="cb">${icon('banknote')}</span>` : '';
    return {
      point: s, priority: selected ? 1000 : finished ? 0 : 200, size: [40, 50], anchor: [20, 48],
      html: `<div class="mk${selected ? ' sel' : ''}${finished && !selected ? ' fin' : ''}" style="color:${color};animation-delay:${Math.min(i * 40, 600)}ms"><div class="b" style="background:${color}">${label}</div>${cash}</div>`,
      title: `${i + 1} · ${s.customer_name}`,
      onSelect: () => { vibrate(15); select(s.id, false); },
    };
  });
  const route = state.route;
  const points = [];
  if (route?.start) points.push({ point: route.start, title: t('route_origin') });
  if (route?.end) points.push({ point: route.end, title: t('destination'), destination: true });
  const loadRoadShape = !state.offline && route?.road_geometry_available &&
    (signal => api('GET', '/api/driver/route/geometry', undefined, signal));
  map.draw({ markers, points, path: route?.map_path || [], loadRoadShape });
  if (!didFit && (stops.length || points.length)) {
    map.fit([...stops, ...points.map(item => item.point)]);
    didFit = true;
  }
}

function panToStop(s) { map.focus(s); }

// ================= header =================
function renderHeader() {
  const name = (state.driver?.name || '').split(' ')[0];
  $('hi').textContent = t(new Date().getHours() < 12 ? 'hello_m' : 'hello_e', { name });
  const sm = state.route?.summary;
  if (!sm) return;
  const fin = sm.done + sm.failed;
  const C = 2 * Math.PI * 19;
  const off = sm.total ? C * (1 - fin / sm.total) : C;
  $('ring').innerHTML = `<svg viewBox="0 0 48 48"><circle class="bgc" cx="24" cy="24" r="19"/><circle class="fgc" cx="24" cy="24" r="19" stroke-dasharray="${C}" stroke-dashoffset="${C}"/></svg><b>${fin}/${sm.total}</b>`;
  requestAnimationFrame(() => requestAnimationFrame(() => { const c = $('ring').querySelector('.fgc'); if (c) c.style.strokeDashoffset = off; }));
  const date = new Date().toLocaleDateString(LANG_INFO[LANG].locale, { weekday: 'long', day: 'numeric', month: 'short' });
  $('sub').innerHTML = sm.cod_expected
    ? `<span class="cash">${icon('wallet')} ${m(sm.cod_collected)}</span>`
    : esc(date);
}

// ================= card =================
function currentStop() { return state.route?.stops.find((s) => s.id === state.selectedId) || null; }
function firstPendingId() {
  const pending = state.route?.stops.filter(stop => stop.status === 'pending') || [];
  const queued = new Set(state.pendingActions.filter(action => !action.error).map(action => action.stopId));
  return pending.find(stop => !queued.has(stop.id))?.id ?? pending[0]?.id ?? null;
}

function animateCard() {
  const c = $('card');
  c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');
}

function renderCard() {
  const card = $('card');
  const stops = state.route?.stops || [];
  const s = currentStop();
  const stopKey = String(s?.id || '');
  const sameStop = card.dataset.stopKey === stopKey;
  const previousScroll = sameStop ? card.querySelector('.card-content')?.scrollTop : 0;
  const notesOpen = sameStop && card.querySelector('.stop-note')?.open;
  card.dataset.stopKey = stopKey;
  if (!sameStop) animateCard();

  if (!stops.length) {
    if (state.offline && !state.route) {
      card.innerHTML = `<div class="center"><p>${esc(t('offline_no_route'))}</p></div>`;
      return;
    }
    card.innerHTML = `<div class="center"><div class="bigic calm">${icon('coffee')}</div><h2>${esc(t('no_orders'))}</h2><p>${esc(t('no_orders_sub'))}</p></div>`;
    return;
  }
  if (!s) {
    const sm = state.route.summary;
    card.innerHTML = `
      <div class="center">
        <div class="bigic gold">${icon('trophy')}</div>
        <h2>${esc(t('all_done'))}</h2>
        <div class="stats3">
          <div><b>${sm.total}</b>${esc(t('total'))}</div>
          <div><b style="color:var(--green)">${sm.done}</b>${esc(t('done'))}</div>
          <div><b style="color:var(--red)">${sm.failed}</b>${esc(t('failed'))}</div>
        </div>
        ${sm.cod_expected ? `<div class="cashsum">${icon('wallet')} ${esc(t('cash_with_you'))}: ${m(sm.cod_collected)}</div>` : ''}
        ${state.route.end ? `<a class="btn-soft" target="${mapsExternalTarget()}" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${state.route.end.lat},${state.route.end.lng}&travelmode=driving">${esc(t('destination'))}</a>` : ''}
        <button class="btn-soft" id="review">${icon('list')} ${esc(t('review'))}</button>
      </div>`;
    $('review').onclick = () => select(stops[0].id);
    return;
  }

  const type = s.type;
  const idx = stops.indexOf(s);
  const wa = phoneIntl(s.phone);
  const rtl = LANG_INFO[LANG].dir === 'rtl';
  const pending = s.status === 'pending';
  const waiting = state.pendingActions.some(action => action.stopId === s.id);
  const badgeCls = pending ? `t-${type}` : `t-${s.status}`;
  const photo = state.photos[s.id];

  const tiles = `
    <div class="tiles">
      ${s.has_cod
        ? `<div class="tile cash"><div class="tic">${icon('banknote')}</div><div><div class="tl">${esc(t(type === 'pickup' ? 'with_order' : 'collect'))}</div><div class="tv">${m(s.cod_amount)}</div></div></div>`
        : `<div class="tile paid"><div class="tic">${icon('circle-check')}</div><div><div class="tl">${esc(t('paid'))}</div><div class="tv">${esc(t('no_cash'))}</div></div></div>`}
      <div class="tile pcs"><div class="tic">${icon('boxes')}</div><div><div class="tl">${esc(t('pieces'))}</div><div class="tv">${n(s.pieces)}</div></div></div>
    </div>`;

  const lower = pending
    ? `
    <div class="acts">
      <a class="act call ${s.phone ? '' : 'off'}" href="tel:${esc(s.phone)}"><span class="circ">${icon('phone')}</span>${esc(t('call'))}</a>
      <a class="act wa ${wa ? '' : 'off'}" href="https://wa.me/${wa}" target="${mapsExternalTarget()}" rel="noopener"><span class="circ">${icon('message-circle')}</span>${esc(t('whatsapp'))}</a>
      ${waiting ? '' : `<button class="act camera" type="button" id="camBtn">
        <span class="circ">${photo ? `<img src="${URL.createObjectURL(photo)}" alt="">` : icon('camera')}</span>${esc(t('photo'))}
      </button>`}
    </div>
    <button type="button" class="map-link" id="previewMap">${icon('map-pin')} ${esc(t('google_maps'))}</button>`
    : `
    <div class="result ${s.status === 'done' ? 'ok' : 'bad'}">
      ${icon(s.status === 'done' ? 'circle-check' : 'circle-x')}
      <span>${s.status === 'done'
        ? `${esc(t('done'))}${(s.collected_amount || (s.has_cod && s.collected_amount === 0)) ? ` · ${esc(t('collected', { amount: fmtMoney(s.collected_amount) }))}` : ''}`
        : `${esc(t('failed'))} · ${esc(reasonLabel(s.fail_reason))}`}</span>
    </div>
    ${s.collected_amount > 0 ? '' : `<button class="undo" data-act="undo">${icon('undo-2')} ${esc(t('undo'))}</button>`}`;

  const actions = pending ? `<div class="trip-actions">
    <a class="trip-navigate" href="${esc(s.nav_url)}" target="${mapsExternalTarget()}" rel="noopener">
      ${icon('navigation')}<span>${esc(t('navigate'))}</span>
    </a>
    ${waiting ? '' : `<div class="slider" id="slider">
      <div class="lbl"><span>${esc(t(type === 'pickup' ? 'slide_pickup' : 'slide_delivery'))}</span></div>
      <button type="button" class="knob" aria-label="${esc(t('confirm'))}">
        ${icon(rtl ? 'chevrons-left' : 'chevrons-right')}
      </button>
    </div>`}
  </div>` : '';
  card.innerHTML = `
    <div class="card-content">
    <div class="c-top c-${type}">
      <div class="tbadge ${badgeCls}">${icon('package')}<span class="arr">${icon(type === 'pickup' ? 'arrow-up' : 'arrow-down')}</span></div>
      <div class="ttext"><div class="tt">${esc(t(type))}</div><div class="th">${esc(t(type === 'pickup' ? 'pickup_hint' : 'delivery_hint'))}</div></div>
      <div class="stopno">${s.seq || idx + 1}<small>/${stops.length}</small></div>
    </div>
    <div class="cname">${esc(s.customer_name)}</div>
    ${s.external_ref ? `<div class="cref">${icon('hash')}<span>${esc(t('ref_no'))}</span><b dir="ltr">${esc(s.external_ref)}</b></div>` : ''}
    ${s.date < state.route.date ? `<div class="caddr">${esc(t('overdue'))} · ${esc(s.date)}</div>` : ''}
    ${s.address ? `<div class="caddr">${icon('map-pin')} ${esc(s.address)}</div>` : ''}
    ${tiles}
    ${s.notes ? `<details class="stop-note" ${notesOpen ? 'open' : ''}>
      <summary>${icon('notebook-pen')} ${esc(t('stop_notes'))}</summary><p>${esc(s.notes)}</p>
    </details>` : ''}
    ${s.photos.length ? `<div class="photos">${s.photos.map((p) => `<img src="${esc(p)}" data-view="${esc(p)}" alt="">`).join('')}</div>` : ''}
    ${lower}
    <div class="bottom">
      ${pending && !waiting ? `<button class="prob" data-act="fail">${icon('triangle-alert')} ${esc(t('problem'))}</button>` : ''}
      <div class="pager">
        <button data-nav="prev" ${idx === 0 ? 'disabled' : ''} aria-label="prev">${icon(rtl ? 'chevron-right' : 'chevron-left')}</button>
        <div class="dots">${stops.map((x) => `<i class="${x.id === s.id ? 'c' : x.status === 'done' ? 'd' : x.status === 'failed' ? 'f' : ''}"></i>`).join('')}</div>
        <button data-nav="next" ${idx === stops.length - 1 ? 'disabled' : ''} aria-label="next">${icon(rtl ? 'chevron-left' : 'chevron-right')}</button>
      </div>
    </div>
    </div>
    ${actions}`;

  card.querySelectorAll('[data-view]').forEach((img) => (img.onclick = () => viewPhoto(img.dataset.view)));
  card.querySelector('[data-nav=prev]').onclick = () => stops[idx - 1] && select(stops[idx - 1].id);
  card.querySelector('[data-nav=next]').onclick = () => stops[idx + 1] && select(stops[idx + 1].id);
  const q = (sel) => card.querySelector(sel);
  if (q('[data-act=fail]')) q('[data-act=fail]').onclick = () => openFail(s);
  if (q('[data-act=undo]')) q('[data-act=undo]').onclick = () => act(() => api('POST', `/api/driver/stops/${s.id}/undo`), () => toast(t('undo')), s.id);
  if (q('#previewMap')) q('#previewMap').onclick = () => showGoogleMap(s.lat, s.lng);
  if (q('#camBtn')) {
    q('#camBtn').onclick = () => {
      const input = $('camInput');
      input.value = '';
      input.onchange = async () => { if (input.files[0]) { state.photos[s.id] = await shrinkImage(input.files[0]); renderCard(); } };
      input.click();
    };
  }
  if (q('#slider')) bindSlider(q('#slider'), (resetSlider) => complete(s, resetSlider), () => {
    if (s.has_cod) { complete(s); return; }
    uiConfirm(t('confirm_stop_q')).then((yes) => { if (yes) complete(s); });
  });
  q('.card-content').scrollTop = previousScroll || 0;
}

function bindSlider(el, onDone, onKeyboard) {
  const knob = el.querySelector('.knob');
  const lbl = el.querySelector('.lbl');
  const rtl = LANG_INFO[LANG].dir === 'rtl';
  let startX = 0;
  let pos = 0;
  let max = 0;
  let dragging = false;
  let moved = false;

  const setPos = (p) => {
    pos = Math.max(0, Math.min(max, p));
    knob.style.transform = `translateX(${rtl ? -pos : pos}px)`;
    lbl.style.opacity = String(max > 0 ? 1 - pos / max : 1);
  };
  knob.addEventListener('pointerdown', (e) => {
    dragging = true; moved = false;
    startX = e.clientX;
    max = el.clientWidth - knob.offsetWidth - 12;
    knob.classList.remove('back');
    knob.setPointerCapture(e.pointerId);
  });
  knob.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = (e.clientX - startX) * (rtl ? -1 : 1);
    if (Math.abs(dx) > 4) moved = true;
    setPos(dx);
  });
  const end = (event) => {
    if (!dragging) return;
    dragging = false;
    if (event.type === 'pointerup' && max > 0 && pos >= max * 0.8) {
      setPos(max);
      vibrate(30);
      onDone(() => { knob.classList.add('back'); setPos(0); });
    } else {
      knob.classList.add('back');
      setPos(0);
      if (event.type === 'pointerup' && !moved) { el.classList.remove('nudge'); void el.offsetWidth; el.classList.add('nudge'); }
    }
  };
  knob.onclick = event => { if (event.detail === 0) onKeyboard(); };
  knob.addEventListener('pointerup', end);
  knob.addEventListener('pointercancel', end);
  lbl.addEventListener('click', () => { el.classList.remove('nudge'); void el.offsetWidth; el.classList.add('nudge'); });
}

function select(id, pan = true) {
  state.selectedId = id;
  drawMap();
  renderCard();
  const s = currentStop();
  if (s && pan) panToStop(s);
}

// ================= actions =================
function openModal(html, cash = false) {
  const sheet = $('sheet');
  sheet.classList.toggle('cash-sheet', cash);
  sheet.innerHTML = html;
  sheet.scrollTop = 0;
  $('modal').classList.remove('hidden');
}
function closeModal() { $('modal').classList.add('hidden'); }
$('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') { closeModal(); closeModal.onClose?.(); } });

function renderOutbox() {
  const notice = $('outboxNotice');
  notice.replaceChildren();
  notice.classList.toggle('hidden', !state.pendingActions.length && !state.offline);
  if (state.offline) notice.textContent = t(state.route ? 'offline_route' : 'offline_no_route') + ' ';
  if (!state.pendingActions.length) return;
  const rejected = state.pendingActions.find(action => action.error);
  if (!rejected) {
    notice.append(t('offline_queued', { n: state.pendingActions.length }));
    return;
  }
  notice.append(`${t('sync_attention')} · ${rejected.name} · ${rejected.error}`);
  for (const [label, discard] of [['retry_sync', false], ['discard_sync', true]]) {
    const button = document.createElement('button');
    button.textContent = t(label);
    button.onclick = async () => {
      try {
        if (discard) {
          if (!(await uiConfirm(t('discard_sync_q'), { danger: true }))) return;
          await driverOutbox.remove(rejected.key);
        } else {
          await driverOutbox.update({ ...rejected, error: null });
        }
        await readOutbox();
        await flushOutbox();
      } catch (e) { toast(e.message); }
    };
    notice.append(button);
  }
}

async function readOutbox() {
  const driverId = state.driver?.id;
  if (!state.token || !driverId) return;
  const actions = await driverOutbox.list(driverId);
  if (!state.token || state.driver?.id !== driverId) return;
  state.pendingActions = actions;
  renderOutbox();
  if (state.route) renderCard();
}

let syncing = false;
async function flushOutbox() {
  if (syncing || !state.token || !navigator.onLine) return;
  syncing = true;
  const token = state.token;
  let sent = false;
  try {
    const actions = await driverOutbox.list(state.driver.id);
    for (const action of actions) {
      if (token !== state.token) break;
      if (action.error) continue;
      try {
        await sendStopAction(action);
      } catch (e) {
        if (!e.status || e.status === 401 || e.status === 429 || e.status >= 500) break;
        await driverOutbox.update({ ...action, error: e.message });
        continue;
      }
      await driverOutbox.remove(action.key);
      sent = true;
    }
    if (token !== state.token) return;
    await readOutbox();
    if (sent) {
      toast(t('sync_done'));
      await load(null);
    }
  } catch (e) { if (sent) toast(e.message); }
  finally { syncing = false; }
}

async function sendStopAction(action) {
  const data = new FormData();
  data.append('action_id', action.id);
  if (action.amount !== undefined) data.append('collected_amount', action.amount);
  if (action.reason) data.append('reason', action.reason);
  if (action.proof) data.append('proof', action.proof, action.proof.name || 'proof.jpg');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    return await api('POST', `/api/driver/stops/${action.stopId}/${action.status}`, data, controller.signal);
  } finally { clearTimeout(timeout); }
}

async function queueStopAction(stop, status, details) {
  if (!state.token || !state.driver) return;
  const driverId = state.driver.id;
  const action = {
    key: `${driverId}/${stop.id}`, id: crypto.randomUUID(), stopId: stop.id, driverId, status,
    name: stop.customer_name, queuedAt: Date.now(), proof: state.photos[stop.id], ...details,
  };
  try {
    await driverOutbox.add(action);
  } catch (e) {
    if (e.name === 'ConstraintError') return;
    if (navigator.onLine) {
      await act(() => sendStopAction(action), () => {
        delete state.photos[stop.id];
        toast(t('sync_done'));
      }, null);
    } else {
      toast(t('sync_storage_error'), 4500);
      renderCard();
    }
    return;
  }
  delete state.photos[stop.id];
  await readOutbox().catch(() => {});
  if (!navigator.onLine || state.offline) {
    const next = firstPendingId();
    if (next && next !== stop.id) select(next);
  }
  await flushOutbox();
}

function submitDone(s, amount) {
  return queueStopAction(s, 'done', { amount });
}

function complete(s, resetSlider) {
  if (!s.has_cod) { submitDone(s); return; }
  closeModal.onClose = resetSlider;
  const officePhone = state.route?.office_phone || '';
  const callOffice = /^\+?\d{7,15}$/.test(officePhone)
    ? `<a class="cash-call" href="tel:${esc(officePhone)}">${icon('phone')} ${esc(t('cash_contact_office'))}</a>` : '';
  openModal(`
    <div class="cash-sheet-content">
    <h2>${icon('banknote')} ${esc(t('how_much'))}</h2>
    <p id="cashDue" class="cash-due">${esc(t('cash_due', { amount: fmtMoney(s.cod_amount) }))}</p>
    <input class="amount" type="number" id="amount" inputmode="decimal" required min="0" step="any" aria-label="${esc(t('how_much'))}" aria-describedby="cashDue cashMismatch">
    <section id="cashMismatch" class="cash-mismatch" role="alert" aria-atomic="true" hidden>
      <div class="cash-mismatch-title">${icon('circle-alert')} <strong>${esc(t(s.type === 'pickup' ? 'cash_pickup_blocked' : 'cash_delivery_blocked'))}</strong></div>
      <dl class="cash-mismatch-values">
        <div><dt>${esc(t('cash_expected_label'))}</dt><dd>${m(s.cod_amount)}</dd></div>
        <div><dt>${esc(t('cash_entered_label'))}</dt><dd id="cashEntered"></dd></div>
      </dl>
      <p class="cash-mismatch-gap" id="cashGap"></p>
    </section>
    </div>
    <div class="cash-sheet-footer">
      <div class="cash-mismatch-office" id="cashOffice" hidden>
        ${callOffice || `<strong class="cash-contact-label">${esc(t('cash_contact_office'))}</strong>`}
        <button type="button" id="reportCash">${esc(t('report_to_office'))}</button>
      </div>
      <p class="cash-mismatch-feedback" id="cashReportFeedback" role="status"></p>
      <div class="cash-sheet-buttons">
        <button class="btn-cancel" id="cancel">${esc(t('back'))}</button>
        <button class="btn-ok" id="ok" disabled>${icon('check')} ${esc(t('confirm'))}</button>
      </div>
    </div>`, true);
  $('cancel').onclick = () => { closeModal(); resetSlider?.(); };
  const amount = $('amount');
  const confirmAmount = $('ok');
  const warning = $('cashMismatch');
  const office = $('cashOffice');
  const entered = $('cashEntered');
  const gap = $('cashGap');
  const due = $('cashDue');
  const report = $('reportCash');
  const feedback = $('cashReportFeedback');
  let sentAmount;
  let sending = false;
  function checkAmount() {
    const valid = amount.validity.valid;
    const difference = valid ? cashGapText(s.cod_amount, amount.valueAsNumber) : '';
    if (difference) {
      entered.textContent = fmtMoney(amount.valueAsNumber);
      gap.textContent = difference;
    }
    warning.hidden = office.hidden = !difference;
    confirmAmount.hidden = !!difference;
    if (!difference) feedback.textContent = '';
    due.hidden = !!difference;
    amount.setAttribute('aria-describedby', difference ? 'cashMismatch' : 'cashDue');
    amount.setAttribute('aria-invalid', String(!!difference));
    confirmAmount.disabled = !valid || !!difference;
    report.disabled = sending || !difference || sentAmount === amount.value;
    return !confirmAmount.disabled;
  }
  amount.oninput = () => {
    feedback.textContent = '';
    checkAmount();
  };
  report.onclick = async () => {
    if (report.disabled) return;
    const reported = amount.value;
    sending = true;
    checkAmount();
    try {
      await api('POST', `/api/driver/stops/${s.id}/cash-alert`, { entered_amount: reported },
        AbortSignal.timeout(10000));
      sentAmount = reported;
      if (amount.value === reported) feedback.textContent = t('office_reported');
    } catch (error) {
      if (amount.value === reported) feedback.textContent = error.status ? error.message : t('office_report_failed');
    } finally {
      sending = false;
      checkAmount();
    }
  };
  confirmAmount.onclick = () => {
    if (!checkAmount()) return;
    closeModal();
    submitDone(s, amount.value);
  };
}

function openFail(s) {
  closeModal.onClose = null;
  const photo = state.photos[s.id];
  openModal(`
    <h2>${icon('triangle-alert')} ${esc(t('what_happened'))}</h2>
    <div class="grid2">
      ${REASONS.map(([code, ic]) => `<button class="opt" data-r="${code}">${icon(ic)}${esc(t(`r_${code}`))}</button>`).join('')}
    </div>
    <button class="camrow ${photo ? 'has' : ''}" id="failCam">${photo ? `<img src="${URL.createObjectURL(photo)}" alt="">` : icon('camera')} ${esc(t(photo ? 'photo_ready' : 'photo'))}</button>
    <button class="btn-cancel" id="cancel">${esc(t('back'))}</button>`);
  $('cancel').onclick = closeModal;
  $('failCam').onclick = () => {
    const input = $('camInput');
    input.value = '';
    input.onchange = async () => { if (input.files[0]) { state.photos[s.id] = await shrinkImage(input.files[0]); openFail(s); } };
    input.click();
  };
  $('sheet').querySelectorAll('[data-r]').forEach((b) => {
    b.onclick = async () => {
      let reason = b.dataset.r;
      if (reason === 'other') {
        reason = (await uiPrompt(t('type_reason')))?.trim();
        if (!reason) return;
      }
      closeModal();
      queueStopAction(s, 'failed', { reason });
    };
  });
}

async function act(fn, onOk, keepId) {
  try {
    await fn();
    onOk();
    const hadPending = !!firstPendingId();
    await load(keepId);
    if (hadPending && !firstPendingId() && state.route.stops.length) setTimeout(() => confetti(120), 500);
  } catch (e) {
    toast(e.message, 4000);
    vibrate(150);
    renderCard();
  }
}

function viewPhoto(src) {
  const v = $('viewer');
  v.querySelector('img').src = src;
  v.classList.remove('hidden');
  v.onclick = () => v.classList.add('hidden');
}

// ================= load =================
// selectId: رقم = اختاره | null = أول طلب مستني | undefined = خليك على نفس الطلب لو لسه مستني
async function load(selectId) {
  const token = state.token;
  const driverId = state.driver?.id;
  if (!token || !driverId) return;
  const version = ++routeLoadVersion;
  let route;
  let offline = false;
  try {
    route = await api('GET', '/api/driver/route', undefined, AbortSignal.timeout(10000));
  } catch (error) {
    if ((error.status && error.status < 500) || token !== state.token || version !== routeLoadVersion) throw error;
    route = state.route || await driverOutbox.loadRoute(driverId).catch(() => null);
    const localDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: route?.timezone || 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date());
    if (route?.date !== localDate || route?.driver?.id !== driverId) route = null;
    offline = true;
  }
  if (token !== state.token || version !== routeLoadVersion) return;

  state.route = route;
  state.offline = offline;
  renderOutbox();
  if (!route) { drawMap(); renderCard(); return; }
  if (!offline) {
    void driverOutbox.saveRoute(driverId, {
      ...route, stops: route.stops.map(({ photos, proof_photo, created_at, updated_at, ...stop }) => ({ ...stop, photos: [] })),
    }).catch(() => {});
  }
  if (route.country_code) state.countryCode = route.country_code;
  setCurrency(route.currency);
  const previousSelected = state.selectedId;
  const firstFit = !didFit;
  const cur = route.stops.find((s) => s.id === state.selectedId);
  if (selectId) state.selectedId = selectId;
  else if (selectId === undefined && cur?.status === 'pending' && !state.pendingActions.some(action => action.stopId === cur.id && !action.error)) { /* keep */ }
  else state.selectedId = firstPendingId();
  renderHeader();
  drawMap();
  renderCard();
  const s = currentStop();
  if (s && (firstFit || s.id !== previousSelected)) panToStop(s);
}

async function optimizeFromHere() {
  if (!navigator.geolocation) { toast(t('gps_wait'), 3500); return; }
  if (!(await uiConfirm(t('reorder_q')))) return;
  try {
    const position = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
      resolve, () => reject(new Error(t('gps_wait'))), { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 }
    ));
    const result = await api('POST', '/api/driver/route/optimize', { lat: position.coords.latitude, lng: position.coords.longitude });
    const routing = result.optimization;
    toast(routing?.source === 'straight' ? t('opt_straight', { km: routing.cost.toFixed(1) }) : t('reordered'), 4500);
    didFit = false;
    await load(null);
  } catch (e) { toast(e.message, 4000); }
}

function start() {
  $('login').classList.add('hidden');
  $('app').classList.remove('hidden');
  initMap();
  setTimeout(() => map.resize(), 50);
  load(null).catch(error => toast(error.message, 4000));
  readOutbox().then(flushOutbox).catch(() => {});
  clearInterval(start.timer);
  start.timer = setInterval(() => {
    if (state.token && document.visibilityState === 'visible' && $('modal').classList.contains('hidden')) {
      flushOutbox();
      load().catch(() => {});
    }
  }, 60000);
}

// ================= boot =================
initDriverTracking();
renderStatic();
$('loginBtn').onclick = doLogin;
$('pin').addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });
$('refresh').onclick = () => {
  const r = $('refresh');
  r.classList.remove('spin'); void r.offsetWidth; r.classList.add('spin');
  flushOutbox();
  load().then(() => { if (!state.offline) toast(t('updated')); }).catch((e) => toast(e.message));
};
$('langBtn').onclick = openLangSheet;
$('hi').onclick = async () => { if (await uiConfirm(t('logout_q'), { okText: t('logout') })) logout(); };
$('locate').onclick = optimizeFromHere;
document.addEventListener('langchange', () => localStorage.setItem('lang_chosen', '1'));

window.addEventListener('online', () => {
  flushOutbox();
  load().catch(() => {});
});
window.addEventListener('offline', () => {
  if (!state.token) return;
  state.offline = true;
  renderOutbox();
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

if (state.token) start(); else showLogin();
