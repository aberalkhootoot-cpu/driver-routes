'use strict';
/* لوحة الأوبريشن (3 لغات) */

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (v) => `<span class="n">${esc(fmtMoney(v))}</span>`;

const st = { key: localStorage.getItem('admin_key'), drivers: [], stops: [], route: null, selected: null, editing: null, today: null };
let map, layer, refreshTimer;
let mapCheckVersion = 0;

async function api(method, url, body) {
  const opts = { method, headers: { ...langHeaders(), 'X-API-Key': st.key } };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(url, opts);
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (res.status === 401) { showLogin(); throw new Error(data?.error || '401'); }
  if (!res.ok) { const e = new Error(data?.error || 'Error'); e.data = data; throw e; }
  return data;
}

function toast(msg, ms = 2500) {
  const el = $('toast');
  el.textContent = msg;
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
  if (!$('main').classList.contains('hidden')) { renderDrivers(); fillDriverFilter(); renderChips(); renderRows(); drawMap(false); }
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
document.querySelectorAll('[data-tab]').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b));
    $('tab-stops').classList.toggle('hidden', b.dataset.tab !== 'stops');
    $('tab-drivers').classList.toggle('hidden', b.dataset.tab !== 'drivers');
    if (b.dataset.tab === 'stops') setTimeout(() => map.invalidateSize(), 50);
  };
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
    const pin = prompt(t('d_new_pin'));
    if (!pin) return;
    try { await api('PATCH', `/api/drivers/${b.dataset.pin}`, { pin }); toast(t('d_changed')); loadDrivers(); } catch (e) { toast(e.message); }
  }));
  R.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = async () => {
    await api('PATCH', `/api/drivers/${b.dataset.toggle}`, { active: b.dataset.active !== '1' });
    loadDrivers();
  }));
  R.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    if (!confirm(t('d_del_q'))) return;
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
const grad = (s) => (s.status === 'done' ? 'g-done' : s.status === 'failed' ? 'g-failed' : s.type === 'pickup' ? 'g-pickup' : 'g-delivery');

async function loadStops() {
  const date = $('date').value;
  const dv = $('driverFilter').value;
  const driverId = currentDriverId();
  if (driverId) {
    st.route = await api('GET', `/api/routes?driver_id=${driverId}&date=${date}&overdue=1`);
    st.stops = st.route.stops;
  } else {
    st.route = null;
    st.stops = await api('GET', `/api/stops?date=${date}&overdue=1${dv === 'none' ? '&driver_id=none' : ''}`);
  }
  $('optimize').disabled = $('openGmaps').disabled = !driverId;
  renderChips();
  renderRows();
  drawMap(true);
  $('previewStop').disabled = !st.stops.some(s => s.id === st.selected);
}

function renderChips() {
  const s = st.stops;
  const sum = (f) => s.reduce((a, x) => a + f(x), 0);
  const done = s.filter((x) => x.status === 'done').length;
  const failed = s.filter((x) => x.status === 'failed').length;
  const exp = sum((x) => x.cod_amount);
  const got = sum((x) => x.collected_amount || 0);
  const pct = s.length ? Math.round(((done + failed) / s.length) * 100) : 0;
  const stat = (g, ic, val, lbl, extra = '', tail = '') =>
    `<div class="stat${extra}"><div class="icw ${g}">${icon(ic)}</div><div style="flex:1"><b class="n">${val}</b><span>${lbl}</span>${tail}</div></div>`;
  $('chips').innerHTML = [
    stat('g-brand', 'list', s.length, `${esc(t('s_stops'))} · ${esc(t('s_finished', { p: pct }))}`),
    stat('g-delivery', 'arrow-down', s.filter((x) => x.type === 'delivery').length, esc(t('s_deliveries'))),
    stat('g-pickup', 'arrow-up', s.filter((x) => x.type === 'pickup').length, esc(t('s_pickups'))),
    stat('g-done', 'check', done, esc(t('s_done'))),
    stat('g-failed', 'triangle-alert', failed, esc(t('s_failed'))),
    stat('g-gray', 'boxes', sum((x) => x.pieces), esc(t('s_pieces'))),
    stat('g-cash', 'banknote', `${money(got)} <small class="muted">/ ${money(exp)}</small>`, esc(t('s_cash')), ' wide',
      `<div class="bar"><i style="width:${exp ? Math.min(100, (got / exp) * 100) : 0}%"></i></div>`),
  ].join('');
  $('chips').querySelectorAll('.stat').forEach((el, i) => (el.style.animationDelay = `${i * 40}ms`));
}

function renderRows() {
  const typeBadge = (s) => `<span class="badge b-${s.type}">${icon(s.type === 'pickup' ? 'arrow-up' : 'arrow-down')} ${esc(t(s.type))}</span>`;
  const cashDetails = (s) => {
    if (s.status !== 'done' || s.collected_amount == null) return '';
    const difference = cashGapText(s.cod_amount, s.collected_amount);
    return `<div class="muted">${esc(t('collected', { amount: fmtMoney(s.collected_amount) }))}</div>
      ${difference ? `<div class="bad">${esc(difference)}</div>` : ''}`;
  };
  $('rows').innerHTML = st.stops.map((s, i) => `
    <tr data-id="${s.id}" class="${s.id === st.selected ? 'sel' : ''}">
      <td><div class="seq ${grad(s)}">${s.status === 'done' ? icon('check') : s.status === 'failed' ? icon('x') : (s.seq ?? (st.route ? '·' : i + 1))}</div></td>
      <td>${typeBadge(s)}${s.date < $('date').value ? `<div class="muted">${esc(t('overdue'))} · ${esc(s.date)}</div>` : ''}</td>
      <td><div class="who"><div class="ava" style="${avaStyle(s.customer_name)}">${esc(String(s.customer_name).trim().charAt(0))}</div><div><b>${esc(s.customer_name)}</b><div class="muted n" dir="ltr" style="text-align:start">${esc(s.phone || '')}${s.external_ref ? ` · ${esc(s.external_ref)}` : ''}</div></div></div></td>
      <td class="cash">${s.cod_amount ? money(s.cod_amount) : '<span class="muted">—</span>'}
        ${cashDetails(s)}</td>
      <td class="n">${s.pieces}</td>
      <td><span class="badge b-${s.status}">${esc(t(`st_${s.status}`))}</span>${s.fail_reason ? `<div class="muted">${esc(reasonLabel(s.fail_reason))}</div>` : ''}${s.proof_photo ? ` <a href="${esc(s.proof_photo)}" target="_blank" title="${esc(t('proof'))}">${icon('image')}</a>` : ''}</td>
      <td><select data-assign="${s.id}"><option value="">—</option>${st.drivers.filter((d) => d.active || d.id === s.driver_id).map((d) => `<option value="${d.id}" ${d.id === s.driver_id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></td>
      <td style="white-space:nowrap">
        <button class="small" data-edit="${s.id}" title="${esc(t('edit'))}">${icon('pencil')}</button>
        ${s.status !== 'pending' ? `<button class="small" data-reset="${s.id}" title="${esc(t('reset'))}">${icon('undo-2')}</button>` : ''}
        <button class="small" data-history="${s.id}" title="${esc(t('history'))}" aria-label="${esc(t('history'))}">${icon('clock')}</button>
        <button class="small danger" data-delstop="${s.id}" title="${esc(t('delete'))}">${icon('trash-2')}</button>
      </td>
    </tr>`).join('') || `<tr><td colspan="8" class="emptyrow"><div>${icon('package')}</div>${esc(t('empty_day'))}<br>${esc(t('empty_day_sub'))}</td></tr>`;

  const R = $('rows');
  R.querySelectorAll('tr[data-id]').forEach((tr) => (tr.onclick = (e) => {
    if (e.target.closest('button,select,a')) return;
    selectStop(Number(tr.dataset.id));
  }));
  R.querySelectorAll('[data-assign]').forEach((sel) => (sel.onchange = async () => {
    await api('PATCH', `/api/stops/${sel.dataset.assign}`, { driver_id: sel.value ? Number(sel.value) : null });
    toast(t('moved'));
    loadStops();
  }));
  R.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => openStopForm(st.stops.find((s) => s.id === Number(b.dataset.edit)))));
  R.querySelectorAll('[data-reset]').forEach((b) => (b.onclick = async () => {
    const stop = st.stops.find(s => s.id === Number(b.dataset.reset));
    if (stop?.collected_amount > 0 && !confirm(t('cash_reset_q', { amount: fmtMoney(stop.collected_amount) }))) return;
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
        return `<p><b>${esc(t(`st_${item.before_status}`))} → ${esc(t(`st_${item.after_status}`))}</b>
          <br><bdi>${esc(cash(item.before_cash))} → ${esc(cash(item.after_cash))}</bdi>
          <br><time class="muted">${esc(time)}</time></p>`;
      }).join('') || esc(t('history_empty'));
      $('historyDlg').showModal();
    } catch (e) { toast(e.message); }
  }));
  R.querySelectorAll('[data-delstop]').forEach((b) => (b.onclick = async () => {
    if (!confirm(t('del_stop_q'))) return;
    try {
      await api('DELETE', `/api/stops/${b.dataset.delstop}`);
      await loadStops();
    } catch (e) { toast(e.message); }
  }));
}

function selectStop(id) {
  st.selected = id;
  $('previewStop').disabled = !st.stops.some(s => s.id === id);
  renderRows();
  drawMap(false);
  const s = st.stops.find((x) => x.id === id);
  if (s) map.setView([s.lat, s.lng], Math.max(map.getZoom(), 14));
  document.querySelector(`tr[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
}

// ---------------- map ----------------
function initMap() {
  map = L.map('amap').setView([25.2048, 55.2708], 11);
  addStreetBasemap(map);
  layer = L.layerGroup().addTo(map);
}

function drawMap(fit) {
  layer.clearLayers();
  st.stops.forEach((s, i) => {
    const sel = s.id === st.selected;
    const label = s.status === 'done' ? icon('check') : s.status === 'failed' ? icon('x') : (s.seq ?? i + 1);
    const ic = L.divIcon({
      className: '',
      html: `<div class="mk${sel ? ' sel' : ''}"><div class="b ${grad(s)}">${label}</div></div>`,
      iconSize: [36, 46], iconAnchor: [18, 44],
    });
    L.marker([s.lat, s.lng], { icon: ic, zIndexOffset: sel ? 1000 : 0 })
      .bindTooltip(`${esc(t(s.type))} · ${esc(s.customer_name)}${s.cod_amount ? ` · ${esc(fmtMoney(s.cod_amount))}` : ''}`)
      .on('click', () => selectStop(s.id))
      .addTo(layer);
  });
  if (st.route) {
    const pts = st.stops.filter(s => s.status === 'pending').map(s => [s.lat, s.lng]);
    if (st.route.start) pts.unshift(st.route.start);
    if (st.route.end) pts.push(st.route.end);
    for (const [point, label] of [[st.route.start, 'route_start'], [st.route.end, 'destination']]) {
      if (point) L.circleMarker(point, { radius: 8, color: '#174a3b', fillOpacity: 0.9 }).bindTooltip(t(label)).addTo(layer);
    }
    if (pts.length > 1) {
      L.polyline(pts, { color: '#fff', weight: 8, opacity: 0.9 }).addTo(layer);
      L.polyline(pts, { color: '#963f00', weight: 4, opacity: 0.85, dashArray: '1 9', lineCap: 'round' }).addTo(layer);
    }
  }
  const bounds = [...st.stops, st.route?.start, st.route?.end].filter(Boolean);
  if (fit && bounds.length) map.fitBounds(L.latLngBounds(bounds.map(s => [s.lat, s.lng])).pad(0.15), { maxZoom: 16 });
}

// ---------------- stop form ----------------
function fillDriverSelect(sel, value) {
  sel.innerHTML = `<option value="">${esc(t('no_driver'))}</option>` +
    st.drivers.filter((d) => d.active || d.id === value).map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('');
  sel.value = value ?? '';
}

async function openStopForm(stop = null) {
  mapCheckVersion++;
  st.editing = stop;
  const f = $('stopForm');
  f.reset();
  $('formErr').textContent = '';
  $('linkStatus').textContent = '';
  $('stopTitle').textContent = stop ? t('f_edit', { name: stop.customer_name }) : t('f_new');
  fillDriverSelect(f.driver_id, stop ? stop.driver_id : currentDriverId());
  f.date.value = stop?.date || $('date').value;

  const pickups = (await api('GET', `/api/stops?date=${f.date.value}&type=pickup`)).filter((p) => p.id !== stop?.id);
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

// ---------------- import ----------------
function parseRows(text) {
  const lines = text.split(/\r?\n/).filter(line => line.trim());
  const rows = lines.map(line => {
    if (line.includes('\t')) return line.split('\t').map(field => field.trim().replace(/^"|"$/g, ''));
    const matches = [...(',' + line).matchAll(/,\s*(?:"((?:[^"]|"")*)"\s*|([^,]*))/g)];
    return matches.map(([, quoted, plain]) => quoted === undefined ? plain.trim() : quoted.replace(/""/g, '"').trim());
  });
  if (rows.length && /النوع|type|قسم/i.test(rows[0][0])) rows.shift();
  return rows.map(([type, name, phone, link, cod, pieces, notes, ref]) => ({
    type: /استلام|pickup|پک/i.test(type || '') ? 'pickup' : 'delivery',
    customer_name: name,
    phone,
    maps_url: link,
    cod_amount: cod || 0,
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
  const button = $('doImport');
  if (button.disabled) return;
  button.disabled = true;
  $('importResult').textContent = t('imp_uploading', { n: stops.length });
  try {
    let res;
    try { res = await api('POST', '/api/stops/bulk', { stops }); }
    catch (err) {
      if (!Array.isArray(err.data?.errors)) throw err;
      res = err.data;
    }
    $('importResult').innerHTML = `<div class="ok">${icon('circle-check')} ${esc(t('imp_ok', { n: res.created.length }))}</div>` +
      (res.skipped?.length ? `<div class="muted">${esc(t('imp_skipped', { n: res.skipped.length }))}</div>` : '') +
      res.errors.map(x => `<div class="bad">${icon('circle-alert')} ${esc(t('imp_row', { n: x.index + 1, e: x.error }))}</div>`).join('');
    if (!res.errors.length) $('importText').value = '';
    await loadStops();
  } catch (e) { $('importResult').textContent = e.message; }
  finally { button.disabled = false; }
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
  $('routeEnd').disabled = $('roundTrip').checked;
  $('routeError').textContent = '';
  $('routeDlg').showModal();
};
$('roundTrip').onchange = () => { $('routeEnd').disabled = $('roundTrip').checked; };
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
$('newStop').onclick = () => openStopForm();
$('reload').onclick = () => loadStops();
$('date').onchange = loadStops;
$('driverFilter').onchange = loadStops;

// ---------------- boot ----------------
async function boot(me) {
  setCurrency(me.currency);
  $('login').classList.add('hidden');
  $('main').classList.remove('hidden');
  if (!map) initMap();
  if (!$('date').value) $('date').value = me.today;
  await loadDrivers();
  await loadStops();
  clearInterval(refreshTimer);
  refreshTimer = setInterval(() => { if (!document.querySelector('dialog[open]')) loadStops().catch(() => {}); }, 60000);
}

renderStatic();
if (st.key) api('GET', '/api/me').then(boot).catch(showLogin);
else showLogin();
