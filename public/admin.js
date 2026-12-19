'use strict';
/* لوحة الأوبريشن (3 لغات) */

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (v) => `<span class="n">${esc(fmtMoney(v))}</span>`;

const st = { key: localStorage.getItem('admin_key'), drivers: [], stops: [], route: null, selected: null, editing: null, today: null };
let map, refreshTimer, stopsVersion = 0;
let changingOrder = false;
let mapCheckVersion = 0;

async function api(method, url, body, signal) {
  const opts = { method, signal, headers: { ...langHeaders(), 'X-API-Key': st.key } };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(url, opts);
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (res.status === 401) { showLogin(); throw new Error(data?.error || '401'); }
  if (!res.ok) { const e = new Error(data?.error || 'Error'); e.data = data; e.status = res.status; throw e; }
  return data;
}

function toast(msg, ms = 2500, undo = null) {
  const el = $('toast');
  el.innerHTML = `${icon('check')}<span>${esc(msg)}</span>`;
  if (undo) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = t('undo');
    button.onclick = async () => {
      el.classList.add('hidden');
      try { await undo(); toast(t('undone')); } catch (error) { toast(error.message, 4000); }
    };
    el.append(button);
    ms = Math.max(ms, 6000);
  }
  el.classList.remove('hidden');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.add('hidden'), ms);
}

// ---------------- language ----------------
function renderStatic() {
  applyI18n();
  document.querySelectorAll('[data-ic]').forEach((el) => {
    el.querySelector(':scope > svg.ic')?.remove();
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.ic));
  });
  $('loginLangs').innerHTML = Object.entries(LANG_INFO).map(([k, v]) => `<button data-l="${k}" lang="${k}" class="${k === LANG ? 'on' : ''}">${v.name}</button>`).join('');
  $('loginLangs').querySelectorAll('[data-l]').forEach((b) => (b.onclick = () => setLang(b.dataset.l)));
  const opts = Object.entries(LANG_INFO).map(([k, v]) => `<option value="${k}" lang="${k}">${v.name}</option>`).join('');
  $('langSel').innerHTML = opts;
  $('langSel').value = LANG;
  const dl = $('driverLang').value || 'ar';
  $('driverLang').innerHTML = opts;
  $('driverLang').value = dl;
  $('driverHelp').innerHTML = esc(t('d_help', { url: '§' })).replace('§', `<code>${esc(location.origin)}/</code>`);
}
$('langSel').onchange = () => setLang($('langSel').value);
document.addEventListener('langchange', () => {
  renderStatic();
  if (!$('main').classList.contains('hidden')) {
    renderDrivers(); fillDriverFilter(); renderChips(); renderRows(); drawMap(false);
    renderCashAlerts(); renderCashReport(); renderWarehouses(); renderDriverLocations();
  }
});

// ---------------- login ----------------
function showLogin() { $('main').classList.add('hidden'); $('login').classList.remove('hidden'); }
async function login() {
  st.key = $('key').value.trim();
  try {
    const me = await api('GET', '/api/me');
    localStorage.setItem('admin_key', st.key);
    $('loginErr').textContent = '';
    boot(me);
  } catch (e) { $('loginErr').textContent = e.message; }
}
$('loginBtn').onclick = login;
$('key').onkeydown = (e) => e.key === 'Enter' && login();
$('logout').onclick = () => { localStorage.removeItem('admin_key'); location.reload(); };

// ---------------- tabs ----------------
const mobileStopsView = matchMedia('(max-width: 760px)');
let stopScope;
let ordersScroll = 0;
let needsMapFit = true;

function stopsMapVisible() {
  return !$('main').classList.contains('hidden') && !$('tab-stops').classList.contains('hidden') &&
    (!mobileStopsView.matches || $('tab-stops').dataset.stopView === 'map');
}

function showStopsMap(point) {
  if (!map || !stopsMapVisible()) return;
  map.resize();
  if (point) {
    needsMapFit = false;
    map.focus(point);
  } else if (needsMapFit) drawMap(true);
}

function setStopsView(view, point) {
  const section = $('tab-stops');
  const changed = section.dataset.stopView !== view;
  if (changed && view === 'map') ordersScroll = window.scrollY;
  section.dataset.stopView = view;
  document.querySelectorAll('[data-stop-view-choice]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.stopViewChoice === view));
  });
  if (view === 'map') {
    showStopsMap(point);
    if (changed) $('mapPanel').scrollIntoView({ block: 'nearest' });
  } else if (changed) window.scrollTo({ top: ordersScroll });
}

function focusStopMap(point) {
  if (mobileStopsView.matches) setStopsView('map', point);
  else showStopsMap(point);
}

function showTab(name) {
  document.body.dataset.tab = name;
  document.querySelectorAll('[data-tab]').forEach(button => {
    const active = button.dataset.tab === name;
    button.classList.toggle('on', active);
    $(`tab-${button.dataset.tab}`).classList.toggle('hidden', !active);
  });
  if (name === 'stops') {
    showStopsMap();
    refreshDriverLocations();
  }
  if (name === 'cash') Promise.all([loadCashAlerts(), loadCashReport()]).catch(error => toast(error.message));
  if (name === 'settings') loadDispatchSettings().catch(error => toast(error.message));
}

document.querySelectorAll('[data-tab]').forEach(button => {
  button.onclick = () => showTab(button.dataset.tab);
});
$('showCashAlerts').onclick = () => showTab('cash');
document.querySelectorAll('[data-stop-view-choice]').forEach(button => {
  button.onclick = () => setStopsView(button.dataset.stopViewChoice);
});
mobileStopsView.addEventListener('change', () => showStopsMap());
document.addEventListener('keydown', (event) => {
  if (event.key !== '/' || event.target.closest('input,select,textarea') || document.body.dataset.tab !== 'stops') return;
  event.preventDefault();
  $('stopSearch').focus();
});

// ---------------- drivers ----------------
function fillDriverFilter() {
  const active = st.drivers.filter((d) => d.active);
  const cur = $('driverFilter').value;
  $('driverFilter').innerHTML =
    active.map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('') +
    `<option value="none">⚠ ${esc(t('unassigned'))}</option><option value="all">${esc(t('all_stops'))}</option>`;
  if (cur && [...$('driverFilter').options].some((o) => o.value === cur)) $('driverFilter').value = cur;
  else if (!active.length) $('driverFilter').value = 'all';
}

function renderDrivers() {
  $('driverRows').innerHTML = st.drivers.map((d) => `
    <tr>
      <td><b>${esc(d.name)}</b></td><td dir="ltr" style="text-align:start" class="n">${esc(d.phone)}</td><td><code>${esc(d.pin)}</code></td>
      <td><select data-lang="${d.id}">${Object.entries(LANG_INFO).map(([k, v]) => `<option value="${k}" lang="${k}" ${k === d.lang ? 'selected' : ''}>${v.name}</option>`).join('')}</select></td>
      <td>${d.active ? `<span class="badge b-done">${esc(t('d_active'))}</span>` : `<span class="badge b-pending">${esc(t('d_inactive'))}</span>`}</td>
      <td style="white-space:nowrap">
        <button class="small" data-pin="${d.id}">${icon('key-round')} ${esc(t('d_change_pin'))}</button>
        <button class="small" data-toggle="${d.id}" data-active="${d.active}">${esc(t(d.active ? 'd_stop' : 'd_start'))}</button>
        <button class="small danger" data-del="${d.id}" title="${esc(t('d_delete'))}">${icon('trash-2')}</button>
      </td>
    </tr>`).join('') || `<tr><td colspan="6" class="muted">${esc(t('d_none'))}</td></tr>`;

  const R = $('driverRows');
  R.querySelectorAll('[data-lang]').forEach((sel) => (sel.onchange = async () => {
    await api('PATCH', `/api/drivers/${sel.dataset.lang}`, { lang: sel.value });
    toast(t('d_changed'));
    loadDrivers();
  }));
  R.querySelectorAll('[data-pin]').forEach((b) => (b.onclick = async () => {
    const pin = await uiPrompt(t('d_new_pin'), { inputMode: 'numeric', okText: t('save') });
    if (!pin) return;
    try { await api('PATCH', `/api/drivers/${b.dataset.pin}`, { pin }); toast(t('d_changed')); loadDrivers(); } catch (e) { toast(e.message); }
  }));
  R.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = async () => {
    await api('PATCH', `/api/drivers/${b.dataset.toggle}`, { active: b.dataset.active !== '1' });
    loadDrivers();
  }));
  R.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    if (!(await uiConfirm(t('d_del_q'), { danger: true, okText: t('delete') }))) return;
    await api('DELETE', `/api/drivers/${b.dataset.del}`);
    loadDrivers().then(loadStops);
  }));
}

async function loadDrivers() {
  st.drivers = await api('GET', '/api/drivers');
  fillDriverFilter();
  renderDrivers();
}

$('driverForm').onsubmit = async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  try {
    await api('POST', '/api/drivers', f);
    e.target.reset();
    $('driverLang').value = 'ar';
    toast(t('d_added'));
    await loadDrivers();
    loadStops();
  } catch (err) { toast(err.message, 4000); }
};

// ---------------- stops ----------------
const currentDriverId = () => { const v = $('driverFilter').value; return /^\d+$/.test(v) ? Number(v) : null; };
const AVA = [['#6366f1', '#8b5cf6'], ['#0ea5e9', '#22d3ee'], ['#f43f5e', '#fb7185'], ['#10b981', '#34d399'], ['#f59e0b', '#fbbf24'], ['#8b5cf6', '#d946ef'], ['#14b8a6', '#2dd4bf'], ['#ef4444', '#f97316']];
function avaStyle(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const [a, b] = AVA[h % AVA.length];
  return `background:linear-gradient(135deg,${a},${b})`;
}
const grad = (s) => (s.status === 'done' ? 's-done' : s.status === 'failed' ? 's-failed' : s.type === 'pickup' ? 's-pickup' : 's-delivery');
let statusSeg = '';

async function loadStops() {
  const date = $('date').value;
  const dv = $('driverFilter').value;
  const driverId = currentDriverId();
  const version = ++stopsVersion;
  const route = driverId ? await api('GET', `/api/routes?driver_id=${driverId}&date=${date}&overdue=1`) : null;
  const stops = route ? route.stops : await api('GET', `/api/stops?date=${date}&overdue=1${dv === 'none' ? '&driver_id=none' : ''}`);
  if (version !== stopsVersion) return;
  const scope = `${date}|${dv}`;
  if (scope !== stopScope) {
    stopScope = scope;
    needsMapFit = true;
    st.selected = null;
  }
  st.route = route;
  st.stops = stops;
  $('optimize').disabled = $('openGmaps').disabled = !driverId;
  renderChips();
  renderRows();
  drawMap(needsMapFit);
  $('previewStop').disabled = !st.stops.some(s => s.id === st.selected);
}

function needsFollowup(stop) {
  return stop.status === 'failed' || (stop.status === 'pending' && stop.date < $('date').value);
}

function renderChips() {
  const s = st.stops;
  const sum = (f) => s.reduce((a, x) => a + f(x), 0);
  const count = (status) => s.filter((x) => x.status === status).length;
  const done = count('done');
  const exp = sum((x) => x.cod_amount);
  const got = sum((x) => x.collected_amount || 0);
  const followups = s.filter(needsFollowup);
  const pct = (part, whole) => (whole ? Math.min(100, (part / whole) * 100) : 0);
  const bar = (part, whole) => `<div class="meter"><i style="width:${pct(part, whole)}%"></i></div>`;
  const kpi = (cls, label, value, tail = '', tag = 'div') =>
    `<${tag} class="kpi ${cls}"${tag === 'button' ? ' type="button" id="followupKpi"' : ''}><div class="l">${label}</div><div class="v n">${value}</div>${tail}</${tag}>`;
  const deliveries = s.filter((x) => x.type === 'delivery').length;
  const left = Math.max(0, exp - got);
  const p = Math.round(pct(got, exp));
  $('chips').innerHTML = [
    kpi('k-cash black', esc(t('k_collected')), money(got),
      `<div class="foot">${exp ? `<span class="pill">${p}%</span>` : ''}<span>${esc(t('of_amount', { amount: fmtMoney(exp) }))}</span></div>`),
    kpi('k-done', esc(t('s_done')), `${done}<small> / ${s.length}</small>`, bar(done, s.length)),
    kpi('k-stops', esc(t('tab_stops')), s.length,
      `<div class="foot"><span>${deliveries} ${esc(t('s_deliveries'))} · ${s.length - deliveries} ${esc(t('s_pickups'))} · ${sum((x) => x.pieces)} ${esc(t('s_pieces'))}</span></div>`),
    kpi(followups.length ? 'alert' : 'quiet', esc(t('followup')), followups.length,
      `<div class="foot"><span>${esc(left ? t('left_amount', { amount: fmtMoney(left) }) : '')}</span></div>`, 'button'),
  ].join('');
  $('navCount').textContent = s.length || '';
  $('listSub').textContent = t('list_sub', { n: s.length });
  const driver = st.drivers.find((d) => d.id === currentDriverId());
  const pending = count('pending');
  $('stopsSub').textContent = [
    new Date(`${$('date').value}T12:00:00`).toLocaleDateString(LANG_INFO[LANG].locale, { weekday: 'long', day: 'numeric', month: 'long' }),
    driver?.name || $('driverFilter').selectedOptions[0]?.textContent || '',
    s.length ? t('remaining_n', { n: pending }) : '',
  ].filter(Boolean).join(' · ');
  renderNextCard();
  $('followupKpi').onclick = () => {
    $('stopFollowup').value = 'followup';
    statusSeg = '';
    renderChips();
    renderRows();
  };

  const segs = [['', t('all_stops'), s.length], ['pending', t('st_pending'), count('pending')],
    ['done', t('st_done'), done], ['failed', t('st_failed'), count('failed')]];
  $('statusSeg').innerHTML = segs.map(([value, label, n]) =>
    `<button type="button" data-seg="${value}" class="${value === statusSeg ? 'on' : ''}" aria-pressed="${value === statusSeg}">${esc(label)} <b class="n">${n}</b></button>`).join('');
  $('statusSeg').querySelectorAll('[data-seg]').forEach((button) => (button.onclick = () => {
    statusSeg = button.dataset.seg;
    renderChips();
    renderRows();
  }));

  const att = $('attention');
  att.classList.toggle('hidden', !followups.length);
  att.innerHTML = followups.length ? `<b>${icon('triangle-alert')}${esc(t('followup'))} · <span class="n">${followups.length}</span></b>` +
    followups.slice(0, 3).map((x) => `<button type="button" data-att="${x.id}"><span>${esc(x.customer_name)} · ${esc(
      x.status === 'failed' ? (x.fail_reason ? reasonLabel(x.fail_reason) : t('st_failed')) : t('overdue'))}</span><span>${
      x.status === 'failed' ? '' : esc(x.date)}</span></button>`).join('') : '';
  att.querySelectorAll('[data-att]').forEach((button) => (button.onclick = () => selectStop(Number(button.dataset.att))));
}

function filterStops() {
  const digits = value => String(value ?? '').normalize('NFKC')
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
  const search = digits($('stopSearch').value).trim().toLowerCase();
  const phoneSearch = /^[+() -]*\d[\d+() -]*$/.test(search) ? search.replace(/\D/g, '') : '';
  const mode = $('stopFollowup').value;
  return st.stops.filter(stop => {
    if (statusSeg && stop.status !== statusSeg) return false;
    const overdue = stop.status === 'pending' && stop.date < $('date').value;
    const failed = stop.status === 'failed';
    if (mode === 'followup' && !overdue && !failed) return false;
    if (mode === 'overdue' && !overdue) return false;
    if (mode === 'failed' && !failed) return false;
    if (mode && !['followup', 'overdue', 'failed'].includes(mode) && (!failed || stop.fail_reason !== mode)) return false;
    return !search || [stop.id, stop.external_ref, stop.customer_name, stop.phone].some(field =>
      digits(field).toLowerCase().includes(search)) ||
      (phoneSearch && digits(stop.phone).replace(/\D/g, '').includes(phoneSearch));
  });
}

async function movePendingStop(id, step) {
  const route = st.route;
  if (changingOrder || !route || route.driver.id !== currentDriverId() || route.date !== $('date').value) return;
  const previous = route.stops.filter(stop => stop.status === 'pending').map(stop => stop.id);
  const index = previous.indexOf(id);
  const next = index + step;
  if (index < 0 || next < 0 || next >= previous.length) return;
  const order = [...previous];
  [order[next], order[index]] = [order[index], order[next]];
  changingOrder = true;
  renderRows();
  try {
    await api('PUT', '/api/routes/order', {
      driver_id: route.driver.id, date: route.date, previous_order: previous, order, include_overdue: true,
    });
    await loadStops();
    toast(t('saved'), 2500, async () => {
      await api('PUT', '/api/routes/order', {
        driver_id: route.driver.id, date: route.date, previous_order: order, order: previous, include_overdue: true,
      });
      await loadStops();
    });
  } catch (error) { toast(error.message, 4000); }
  finally { changingOrder = false; renderRows(); }
}

function renderRows() {
  const visible = filterStops();
  const pendingIds = st.route && !$('stopSearch').value.trim() && !$('stopFollowup').value && !statusSeg
    ? st.route.stops.filter(stop => stop.status === 'pending').map(stop => stop.id) : [];
  const reorderButtons = stop => {
    const i = pendingIds.indexOf(stop.id);
    if (i < 0 || pendingIds.length < 2) return '';
    return [[-1, 'arrow-up', 'order_up', i === 0], [1, 'arrow-down', 'order_down', i === pendingIds.length - 1]]
      .map(([step, symbol, label, edge]) => `<button class="small" data-move-stop="${stop.id}" data-step="${step}"
        title="${esc(t(label))}" aria-label="${esc(t(label))}" ${edge || changingOrder ? 'disabled' : ''}>${icon(symbol)}</button>`).join('');
  };
  const nextId = st.route?.stops.find((stop) => stop.status === 'pending')?.id;
  const statusCell = (s) => {
    if (s.status === 'pending') {
      if (s.date < $('date').value) return `<span class="badge b-failed">${esc(t('overdue'))}</span>`;
      return s.id === nextId ? `<span class="badge b-next">${esc(t('going_now'))}</span>` : `<span class="badge">${esc(t('st_pending'))}</span>`;
    }
    const label = s.status === 'failed' && s.fail_reason ? reasonLabel(s.fail_reason) : t(`st_${s.status}`);
    return `<span class="badge b-${s.status}">${esc(label)}</span>${s.proof_photo ? `<a href="${esc(s.proof_photo)}" target="_blank" title="${esc(t('proof'))}">${icon('image')}</a>` : ''}`;
  };
  const cashCell = (s) => {
    if (!s.cod_amount && !s.collected_amount) return '<span class="cash-none">—</span>';
    const gap = s.status === 'done' && s.collected_amount != null ? cashGapText(s.cod_amount, s.collected_amount) : '';
    if (s.status === 'done' && s.collected_amount != null) {
      return `${money(s.collected_amount)}${gap ? `<span class="cash-sub bad">${esc(gap)}</span>` : ''}`;
    }
    return money(s.cod_amount);
  };
  $('rows').innerHTML = visible.map((s, i) => `
    <tr data-id="${s.id}" class="${s.id === st.selected ? 'sel' : ''}${s.id === nextId ? ' cur' : ''}">
      <td class="order-seq"><div class="seq ${grad(s)}">${s.status === 'done' ? icon('check') : s.status === 'failed' ? icon('x') : (s.seq || i + 1)}</div></td>
      <td class="order-who who"><b title="${esc(s.customer_name)}">${esc(s.customer_name)}</b>${s.external_ref ? `<span class="ref n" dir="ltr" title="${esc(t('ref_no'))}">#${esc(s.external_ref)}</span>` : ''}</td>
      <td class="order-type"><span class="ty">${icon(s.type === 'pickup' ? 'arrow-up' : 'arrow-down')}${esc(t(s.type))}</span>
        · <span class="pcs" title="${esc(t('s_pieces'))}">${icon('boxes')}<span class="n">${s.pieces}</span></span>${s.phone ? ` · <span class="n" dir="ltr">${esc(s.phone)}</span>` : ''}${s.date < $('date').value ? ` · ${esc(s.date)}` : ''}</td>
      <td class="cash order-cash n">${cashCell(s)}</td>
      <td class="order-pieces n">${s.pieces}</td>
      <td class="order-status">${statusCell(s)}</td>
      <td class="order-driver"><span class="mobile-stop-label">${esc(t('th_driver'))}</span><select data-assign="${s.id}" aria-label="${esc(t('th_driver'))}"><option value="">—</option>${st.drivers.filter((d) => d.active || d.id === s.driver_id).map((d) => `<option value="${d.id}" ${d.id === s.driver_id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></td>
      <td class="order-actions">
        <button type="button" class="small mobile-stop-map" data-stop-map="${s.id}">${icon('map-pin')} ${esc(t('stop_map'))}</button>
        ${reorderButtons(s)}
        ${s.status === 'failed' || (s.status === 'pending' && s.date < $('date').value)
          ? `<button class="small" data-reschedule="${s.id}">${esc(t('reschedule'))}</button>` : ''}
        <button class="small" data-edit="${s.id}" title="${esc(t('edit'))}">${icon('pencil')} ${esc(t('edit'))}</button>
        ${s.status !== 'pending' ? `<button class="small" data-reset="${s.id}" title="${esc(t('reset'))}">${icon('undo-2')}</button>` : ''}
        <button class="small" data-history="${s.id}" title="${esc(t('history'))}" aria-label="${esc(t('history'))}">${icon('clock')}</button>
        <button class="small danger" data-delstop="${s.id}" title="${esc(t('delete'))}">${icon('trash-2')}</button>
      </td>
    </tr>`).join('') || `<tr><td colspan="8" class="emptyrow"><div>${icon('package')}</div>${esc(t(st.stops.length ? 'no_matching_stops' : 'empty_day'))}${st.stops.length ? '' : '<br>' + esc(t('empty_day_sub'))}</td></tr>`;

  const R = $('rows');
  R.querySelectorAll('tr[data-id]').forEach((tr) => (tr.onclick = (e) => {
    if (e.target.closest('button,select,a')) return;
    selectStop(Number(tr.dataset.id));
  }));
  R.querySelectorAll('[data-stop-map]').forEach(button => {
    button.onclick = () => selectStop(Number(button.dataset.stopMap), true);
  });
  R.querySelectorAll('[data-assign]').forEach((sel) => (sel.onchange = async () => {
    const id = sel.dataset.assign;
    const before = st.stops.find((stop) => stop.id === Number(id))?.driver_id ?? null;
    try {
      await api('PATCH', `/api/stops/${id}`, { driver_id: sel.value ? Number(sel.value) : null });
      toast(t('moved'), 2500, async () => {
        await api('PATCH', `/api/stops/${id}`, { driver_id: before });
        await loadStops();
      });
    } catch (error) { toast(error.message, 4000); }
    loadStops();
  }));
  R.querySelectorAll('[data-move-stop]').forEach(button => {
    button.onclick = () => movePendingStop(Number(button.dataset.moveStop), Number(button.dataset.step));
  });
  R.querySelectorAll('[data-reschedule]').forEach(button => {
    button.onclick = () => openReschedule(st.stops.find(item => item.id === Number(button.dataset.reschedule)));
  });
  R.querySelectorAll('[data-edit]').forEach(button => {
    button.onclick = () => openStopForm(st.stops.find(stop => stop.id === Number(button.dataset.edit)))
      .catch(error => toast(error.message));
  });
  R.querySelectorAll('[data-reset]').forEach((b) => (b.onclick = async () => {
    const stop = st.stops.find(s => s.id === Number(b.dataset.reset));
    if (stop?.collected_amount > 0 && !(await uiConfirm(t('cash_reset_q', { amount: fmtMoney(stop.collected_amount) }), { danger: true }))) return;
    try {
      await api('PATCH', `/api/stops/${b.dataset.reset}`, { status: 'pending' });
      await loadStops();
    } catch (e) { toast(e.message); }
  }));
  R.querySelectorAll('[data-history]').forEach((b) => (b.onclick = async () => {
    try {
      const history = await api('GET', `/api/stops/${b.dataset.history}/history`);
      $('historyRows').innerHTML = history.map(item => {
        const cash = amount => amount == null ? '—' : fmtMoney(amount);
        const time = new Date(item.recorded_at).toLocaleString(LANG_INFO[LANG].locale);
        if (item.from_date) return `<p><b>${esc(t('reschedule'))}</b> <bdi>${esc(item.from_date)} → ${esc(item.to_date)}</bdi>
          ${item.reason ? `<br>${esc(reasonLabel(item.reason))}` : ''}<br><time class="muted">${esc(time)}</time></p>`;
        return `<p><b>${esc(t(`st_${item.before_status}`))} → ${esc(t(`st_${item.after_status}`))}</b>
          <br><bdi>${esc(cash(item.before_cash))} → ${esc(cash(item.after_cash))}</bdi>
          <br><time class="muted">${esc(time)}</time></p>`;
      }).join('') || esc(t('history_empty'));
      $('historyDlg').showModal();
    } catch (e) { toast(e.message); }
  }));
  R.querySelectorAll('[data-delstop]').forEach((b) => (b.onclick = async () => {
    const id = b.dataset.delstop;
    if (!(await uiConfirm(t('del_stop_q'), { danger: true, okText: t('delete') }))) return;
    try {
      await api('DELETE', `/api/stops/${id}`);
      await loadStops();
    } catch (e) {
      if (e.status !== 409) { toast(e.message, 4000); return; }
      // الطلب عليه تحصيل أو مربوط باستلام: حذف نهائي بعد كتابة رقم الطلب
      const typed = await uiPrompt(t('force_del_q', { id }), { danger: true, inputMode: 'numeric', placeholder: id, okText: t('delete') });
      if (typed === null) return;
      if (typed.trim().replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)) !== id) {
        toast(t('force_del_wrong'), 4000);
        return;
      }
      try {
        await api('DELETE', `/api/stops/${id}?force=1&confirm=${id}`);
        toast(t('force_del_done'), 4000);
        await loadStops();
      } catch (error) { toast(error.message, 4000); }
    }
  }));
}

function selectStop(id, revealMap = false) {
  st.selected = id;
  const stop = st.stops.find(item => item.id === id);
  $('previewStop').disabled = !stop;
  renderRows();
  drawMap(false);
  if (stop && (revealMap || stopsMapVisible())) focusStopMap(stop);
  document.querySelector(`tr[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// "next" card on the map: the stop the driver is heading to.
function renderNextCard() {
  const card = $('nextCard');
  const next = st.route?.stops.find((stop) => stop.status === 'pending' && stop.date >= $('date').value)
    || st.route?.stops.find((stop) => stop.status === 'pending');
  card.classList.toggle('hidden', !next);
  if (!next) { card.innerHTML = ''; return; }
  let eta = '';
  const live = typeof driverLocations !== 'undefined' &&
    driverLocations.drivers.find((d) => d.driver_id === st.route.driver.id && d.current_fix && !d.stopped_at && d.sampled_at !== null);
  if (live && Number.isFinite(live.lat) && Number.isFinite(next.lat)) {
    const rad = (v) => (v * Math.PI) / 180;
    const dLat = rad(next.lat - live.lat), dLng = rad(next.lng - live.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(live.lat)) * Math.cos(rad(next.lat)) * Math.sin(dLng / 2) ** 2;
    const km = 2 * 6371 * Math.asin(Math.sqrt(h)) * 1.3;
    eta = t('eta_min', { n: Math.max(1, Math.round((km / 25) * 60)) });
  }
  card.innerHTML = `<div class="nl">${esc(t('next_up'))}</div>
    <b>${esc(next.customer_name)}</b>
    <div class="nm">${esc(t(next.type))} · <span class="n">${next.pieces}</span> ${esc(t('s_pieces'))}${next.cod_amount ? ` · ${money(next.cod_amount)}` : ''}</div>
    ${eta ? `<span class="tag">${esc(eta)}</span>` : ''}`;
  card.onclick = () => selectStop(next.id, true);
}

// ---------------- map ----------------
function initMap() {
  map = createRouteMap($('amap'), { lineColor: '#0b0c0c' });
}

function drawMap(fit) {
  const markers = st.stops.map((s, i) => {
    const selected = s.id === st.selected;
    const label = s.status === 'done' ? icon('check') : s.status === 'failed' ? icon('x') : (s.seq ?? i + 1);
    return {
      point: s, priority: selected ? 1000 : 0, size: [34, 34], anchor: [17, 17],
      html: `<div class="mk${selected ? ' sel' : ''}"><div class="b ${grad(s)}">${label}</div></div>`,
      title: `${t(s.type)} · ${s.customer_name}${s.cod_amount ? ` · ${fmtMoney(s.cod_amount)}` : ''}`,
      onSelect: () => selectStop(s.id),
    };
  });
  const route = st.route;
  const points = [];
  if (route?.start) points.push({ point: route.start, title: t('route_origin') });
  if (route?.end) points.push({ point: route.end, title: t('destination'), destination: true });
  const loadRoadShape = route?.road_geometry_available && (signal => {
    const query = new URLSearchParams({ driver_id: route.driver.id, date: route.date, overdue: '1' });
    return api('GET', `/api/routes/geometry?${query}`, undefined, signal);
  });
  map.draw({ markers, points, path: route?.map_path || [], loadRoadShape });
  if (fit && stopsMapVisible() && (st.stops.length || points.length)) {
    map.fit([...st.stops, ...points.map(item => item.point)]);
    needsMapFit = false;
  }
}

// ---------------- stop form ----------------
function fillDriverSelect(sel, value) {
  sel.innerHTML = `<option value="">${esc(t('no_driver'))}</option>` +
    st.drivers.filter((d) => d.active || d.id === value).map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('');
  sel.value = value ?? '';
}

async function openStopForm(stop = null) {
  const version = ++mapCheckVersion;
  const date = stop?.date || $('date').value;
  const pickups = (await api('GET', `/api/stops?date=${date}&type=pickup`)).filter(pickup => pickup.id !== stop?.id);
  if (stop?.depends_on && !pickups.some(pickup => pickup.id === stop.depends_on)) {
    pickups.push(await api('GET', `/api/stops/${stop.depends_on}`));
  }
  if (version !== mapCheckVersion) return;

  st.editing = stop;
  const f = $('stopForm');
  f.reset();
  $('formErr').textContent = '';
  $('linkStatus').textContent = '';
  $('stopTitle').textContent = stop ? t('f_edit', { name: stop.customer_name }) : t('f_new');
  fillDriverSelect(f.driver_id, stop ? stop.driver_id : currentDriverId());
  f.date.value = date;

  f.depends_on.innerHTML = '<option value="">—</option>' + pickups.map((p) => `<option value="${p.id}">↑ ${esc(p.customer_name)}${p.external_ref ? ` (${esc(p.external_ref)})` : ''}</option>`).join('');

  if (stop) {
    f.type.value = stop.type;
    for (const k of ['maps_url', 'customer_name', 'phone', 'cod_amount', 'pieces', 'address', 'notes', 'external_ref']) f[k].value = stop[k] ?? '';
    f.lat.value = stop.lat; f.lng.value = stop.lng;
    f.depends_on.value = stop.depends_on ?? '';
    $('linkStatus').innerHTML = `<span class="ok">${icon('map-pin')} ${stop.lat.toFixed(5)}, ${stop.lng.toFixed(5)}</span>`;
    $('existingPhotos').innerHTML = stop.photos.map((p) => `<a href="${esc(p)}" target="_blank"><img src="${esc(p)}" alt=""></a>`).join('');
  } else {
    f.lat.value = ''; f.lng.value = '';
    $('existingPhotos').innerHTML = '';
  }
  $('stopDlg').showModal();
}

$('stopForm').maps_url.addEventListener('input', () => {
  mapCheckVersion++;
  const f = $('stopForm');
  f.lat.value = ''; f.lng.value = '';
  $('linkStatus').textContent = '';
});

$('checkLink').onclick = async () => {
  const f = $('stopForm');
  const version = ++mapCheckVersion;
  const input = f.maps_url.value;
  const isCurrent = () => version === mapCheckVersion && $('stopDlg').open && f.maps_url.value === input;
  $('linkStatus').textContent = t('f_searching');
  try {
    const r = await api('POST', '/api/parse-link', { url: input });
    if (!isCurrent()) return;
    f.lat.value = r.lat; f.lng.value = r.lng;
    $('linkStatus').innerHTML = `<span class="ok">${icon('circle-check')} ${esc(t('f_found', { c: `${r.lat.toFixed(5)}, ${r.lng.toFixed(5)}` }))}</span> <button type="button" class="small">${esc(t('google_maps'))}</button>`;
    $('linkStatus').querySelector('button').onclick = () => showGoogleMap(r.lat, r.lng);
  } catch (e) {
    if (!isCurrent()) return;
    $('linkStatus').innerHTML = `<span class="bad">${icon('circle-alert')} ${esc(e.message)}</span>`;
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
    if (!st.editing || f.maps_url.value !== (st.editing.maps_url ?? '')) fields.maps_url = f.maps_url.value;

    let saved;
    if (st.editing) {
      saved = await api('PATCH', `/api/stops/${st.editing.id}`, fields);
      if (f.photos.files.length) {
        const fd = new FormData();
        (await Promise.all([...f.photos.files].map((p) => shrinkImage(p)))).forEach((p) => fd.append('photos', p));
        await api('POST', `/api/stops/${saved.id}/photos`, fd);
      }
    } else {
      const fd = new FormData();
      for (const [k, v] of Object.entries(fields)) if (v !== null && v !== undefined && v !== '') fd.append(k, v);
      (await Promise.all([...f.photos.files].map((p) => shrinkImage(p)))).forEach((p) => fd.append('photos', p));
      saved = await api('POST', '/api/stops', fd);
    }
    $('stopDlg').close();
    toast(t('saved'));
    await loadStops();
    selectStop(saved.id);
  } catch (err) {
    $('formErr').textContent = err.message;
  } finally {
    $('saveStop').disabled = false;
  }
};

// ---------------- route actions ----------------
const routeForm = $('routeForm');
const asCoords = (p) => p ? `${p.lat}, ${p.lng}` : '';
$('optimize').onclick = () => {
  const route = st.route;
  if (!route || route.driver?.id !== currentDriverId() || route.date !== $('date').value) return;
  routeForm.dataset.driverId = route.driver.id;
  routeForm.dataset.date = route.date;
  $('routeStart').value = asCoords(route.start);
  $('routeEnd').value = asCoords(route.end);
  $('roundTrip').checked = !!route.end && asCoords(route.start) === asCoords(route.end);
  $('endWarehouse').disabled = $('routeEnd').disabled = $('roundTrip').checked;
  $('startWarehouse').value = $('endWarehouse').value = '';
  $('routeError').textContent = '';
  $('routeDlg').showModal();
};
$('roundTrip').onchange = () => { $('endWarehouse').disabled = $('routeEnd').disabled = $('roundTrip').checked; };
$('cancelRoute').onclick = () => $('routeDlg').close();
routeForm.onsubmit = async (event) => {
  event.preventDefault();
  if ($('sortRoute').disabled) return;
  $('sortRoute').disabled = true;
  const startText = $('routeStart').value.trim();
  const endText = $('roundTrip').checked ? startText : $('routeEnd').value.trim();
  const parse = async (url, label) => {
    try { return await api('POST', '/api/parse-link', { url }); }
    catch (e) { throw new Error(t(label) + ' — ' + e.message); }
  };
  const driverId = Number(routeForm.dataset.driverId);
  const date = routeForm.dataset.date;
  $('routeError').textContent = t('f_searching');
  try {
    const start = await parse(startText, 'route_start');
    const end = endText === startText ? start : await parse(endText, 'route_end');
    const r = await api('POST', '/api/routes/optimize', { driver_id: driverId, date, start, end, include_overdue: true });
    $('routeDlg').close();
    needsMapFit = true;
    const o = r.optimization;
    toast(o.source === 'osrm' ? t('opt_osrm', { m: Math.round(o.cost / 60) }) : t('opt_straight', { km: o.cost.toFixed(1) }), 4000);
    await loadStops();
  } catch (e) { $('routeError').textContent = e.message; } finally { $('sortRoute').disabled = false; }
};
$('previewStop').onclick = () => {
  const stop = st.stops.find(s => s.id === st.selected);
  if (stop) showGoogleMap(stop.lat, stop.lng);
};
$('openGmaps').onclick = () => {
  const links = st.route?.google_maps_urls || [];
  if (!links.length) return toast(t('no_pending'));
  if (links.length === 1) return window.open(links[0], '_blank', 'noopener');
  $('mapLegs').innerHTML = links.map((url, i) => `<p><a href="${esc(url)}" target="_blank" rel="noopener">${esc(t('leg', { n: i + 1 }))}</a></p>`).join('');
  $('mapLinksDlg').showModal();
};
$('newStop').onclick = () => openStopForm().catch(error => toast(error.message));
$('reload').onclick = () => loadStops();
$('date').onchange = loadStops;
$('driverFilter').onchange = () => {
  renderDriverLocations();
  loadStops();
};

// ---------------- boot ----------------
async function boot(me) {
  setCurrency(me.currency);
  $('login').classList.add('hidden');
  $('main').classList.remove('hidden');
  if (!map) initMap();
  st.today = me.today;
  if (!$('date').value) $('date').value = me.today;
  if (!$('cashDate').value) $('cashDate').value = me.today;
  await loadDrivers();
  await loadStops();
  refreshDriverLocations();
  clearInterval(boot.locationsTimer);
  boot.locationsTimer = setInterval(refreshDriverLocations, 15000);
  clearInterval(refreshTimer);
  loadDispatchSettings().catch(error => toast(error.message));
  loadCashAlerts().catch(() => {});
  refreshTimer = setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    loadCashAlerts().catch(() => {});
    if (document.querySelector('dialog[open]')) return;
    if (!$('tab-stops').classList.contains('hidden')) loadStops().catch(() => {});
    if (!$('tab-cash').classList.contains('hidden')) loadCashReport().catch(() => {});
  }, 30000);
}

$('stopSearch').oninput = renderRows;
$('stopFollowup').onchange = renderRows;
initDispatch();
initImportDialog();
document.addEventListener('visibilitychange', refreshDriverLocations);
renderStatic();
if (st.key) api('GET', '/api/me').then(boot).catch(showLogin);
else showLogin();
