'use strict';

const dispatch = { warehouses: [], alerts: [], report: null, reportVersion: 0 };
const fmtCents = cents => fmtMoney(cents / 100);
const dispatchDriver = (name, id) => name || `#${id}`;

function cashCell(key, value, className = '') {
  return `<td class="${className}">${key ? `<span class="cash-cell-label">${esc(t(key))}</span><div class="cash-cell-value">${value}</div>` : value}</td>`;
}

function renderCashAlerts() {
  const button = $('showCashAlerts');
  button.classList.toggle('hidden', !dispatch.alerts.length);
  button.textContent = t('cash_alert_count', { n: dispatch.alerts.length });
  const area = $('cashAlerts');
  const rows = dispatch.alerts.map(alert => `<tr>
    ${cashCell('order_number', `<button type="button" class="small" data-alert-stop="${alert.stop_id}">${esc(alert.external_ref || '#' + alert.stop_id)}</button> ${esc(alert.customer_name || '')}`)}
    ${cashCell('f_driver', esc(dispatchDriver(alert.driver_name, alert.driver_id)))}
    ${cashCell('cash_expected_label', esc(fmtCents(alert.expected_cents)))}
    ${cashCell('cash_entered_label', esc(fmtCents(alert.entered_cents)))}
    ${cashCell('cash_difference', `<bdi class="bad">${esc(fmtCents(alert.entered_cents - alert.expected_cents))}</bdi>`)}
    ${cashCell('', `<button class="small" type="button" data-alert-close="${alert.id}">${esc(t('reviewed'))}</button>`, 'cash-action')}
  </tr>`).join('');
  area.innerHTML = rows ? dispatchTable(['order_number', 'f_driver', 'cash_expected_label', 'cash_entered_label', 'cash_difference', ''], rows, true)
    : `<p class="muted">${esc(t('cash_no_alerts'))}</p>`;
}

function dispatchTable(headings, rows, cash = false) {
  return `<table${cash ? ' class="cash-table"' : ''}><thead><tr>${headings.map(key => `<th>${key ? esc(t(key)) : ''}</th>`).join('')}</tr></thead>
    <tbody>${rows}</tbody></table>`;
}

async function loadCashAlerts() {
  dispatch.alerts = await api('GET', '/api/dispatch/cash-alerts');
  renderCashAlerts();
}

const cashColumns = ['f_driver', 'cash_shift_collected', 'cash_handed', 'cash_balance'];
const receiptColumns = ['f_driver', 'received_by', 'handover_amount', 'received_at'];

function renderCashReport() {
  const report = dispatch.report;
  $('downloadCash').disabled = !report;
  if (!report) {
    $('cashReport').replaceChildren();
    $('cashReceipts').replaceChildren();
    return;
  }
  const rows = report.drivers.map(row => `<tr>
    ${cashCell('f_driver', esc(dispatchDriver(row.name, row.driver_id)))}
    ${cashCell('cash_shift_collected', esc(fmtCents(row.collected_cents)))}
    ${cashCell('cash_handed', esc(fmtCents(row.handed_cents)))}
    ${cashCell('cash_balance', `<strong>${esc(fmtCents(row.balance_cents))}</strong>`)}
    ${cashCell('', report.date === st.today && row.balance_cents > 0 ? `<button type="button" class="small" data-handover="${row.driver_id}">${esc(t('record_handover'))}</button>` : '', 'cash-action')}
  </tr>`).join('');
  const receipts = report.handovers.map(row => `<tr>
    ${cashCell('f_driver', esc(dispatchDriver(row.name, row.driver_id)))}
    ${cashCell('received_by', esc(row.received_by))}
    ${cashCell('handover_amount', esc(fmtCents(row.cents)))}
    ${cashCell('received_at', esc(new Date(row.received_at).toLocaleString(LANG_INFO[LANG].locale)))}
  </tr>`).join('');
  $('cashReport').innerHTML = dispatchTable([...cashColumns, ''], rows, true);
  $('cashReceipts').innerHTML = receipts ? dispatchTable(receiptColumns, receipts, true) : '';
}

async function loadCashReport() {
  const date = $('cashDate').value;
  const version = ++dispatch.reportVersion;
  if (dispatch.report?.date !== date) {
    dispatch.report = null;
    renderCashReport();
  }
  if (!date) return;
  const data = await api('GET', `/api/dispatch/cash-report?date=${encodeURIComponent(date)}`);
  if (version !== dispatch.reportVersion) return;
  dispatch.report = data;
  renderCashReport();
}

function downloadCashReport() {
  const report = dispatch.report;
  if (!report) return;
  const currency = CURRENCY;
  const rows = [
    [t('f_date'), report.date, currency],
    cashColumns.map(key => t(key)),
    ...report.drivers.map(row => [dispatchDriver(row.name, row.driver_id), row.collected_cents / 100, row.handed_cents / 100, row.balance_cents / 100]),
    [],
    receiptColumns.map(key => t(key)),
    ...report.handovers.map(row => [dispatchDriver(row.name, row.driver_id), row.received_by, row.cents / 100, row.received_at]),
  ];
  const preserve = value => {
    if (typeof value === 'number') return value.toFixed(2);
    const label = /^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
    return '"' + label.replace(/"/g, '""') + '"';
  };
  const csv = rows.map(row => row.map(preserve).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `driver-cash-${report.date}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderWarehouses() {
  const rows = dispatch.warehouses.map(warehouse => `<tr><td>${esc(warehouse.name)}</td>
    <td><bdi>${warehouse.lat},${warehouse.lng}</bdi></td>
    <td><button type="button" class="small" data-delete-warehouse="${warehouse.id}">${esc(t('remove_warehouse'))}</button></td></tr>`).join('');
  $('warehouseRows').innerHTML = rows ? dispatchTable(['warehouse_name', 'f_link', ''], rows) :
    `<p class="muted">${esc(t('no_warehouses'))}</p>`;
  const options = `<option value="">${esc(t('choose_warehouse'))}</option>` +
    dispatch.warehouses.map(warehouse => `<option value="${warehouse.id}">${esc(warehouse.name)}</option>`).join('');
  for (const id of ['startWarehouse', 'endWarehouse']) {
    const select = $(id);
    const previous = select.value;
    select.innerHTML = options;
    if ([...select.options].some(option => option.value === previous)) select.value = previous;
    select.classList.toggle('hidden', !dispatch.warehouses.length);
  }
}

async function loadDispatchSettings() {
  const data = await api('GET', '/api/dispatch/settings');
  dispatch.warehouses = data.warehouses;
  $('officeForm').elements.phone.value = data.office_phone;
  renderWarehouses();
}

let handover;
function openHandover(driverId) {
  const row = dispatch.report?.drivers.find(item => item.driver_id === driverId);
  if (!row || row.balance_cents <= 0) return;
  const form = $('handoverForm');
  form.reset();
  form.elements.amount.value = (row.balance_cents / 100).toFixed(2);
  form.elements.amount.max = form.elements.amount.value;
  $('handoverHint').textContent = dispatchDriver(row.name, row.driver_id);
  $('handoverError').textContent = '';
  handover = { driverId, id: crypto.randomUUID() };
  $('handoverDlg').showModal();
}

function dispatchSubmit(form, submit, showError = message => toast(message, 4000)) {
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button[type=submit]');
    if (button.disabled) return;
    button.disabled = true;
    try { await submit(form.elements); }
    catch (error) { showError(error.message); }
    finally { button.disabled = false; }
  };
}

let rescheduleStop;
function openReschedule(stop) {
  if (!stop) return;
  const form = $('rescheduleForm');
  form.reset();
  form.elements.date.min = st.today;
  form.elements.date.value = st.today;
  $('rescheduleName').textContent = stop.customer_name;
  $('rescheduleError').textContent = '';
  rescheduleStop = stop;
  $('rescheduleDlg').showModal();
}

function initDispatch() {
  $('cancelReschedule').onclick = () => $('rescheduleDlg').close();
  dispatchSubmit($('rescheduleForm'), async fields => {
    await api('POST', `/api/stops/${rescheduleStop.id}/reschedule`, {
      date: fields.date.value, previous_date: rescheduleStop.date, previous_status: rescheduleStop.status,
    });
    $('rescheduleDlg').close();
    await loadStops();
  }, message => { $('rescheduleError').textContent = message; });
  $('cashDate').onchange = () => loadCashReport().catch(error => toast(error.message));
  $('downloadCash').onclick = downloadCashReport;
  $('cashReport').onclick = event => {
    const button = event.target.closest('[data-handover]');
    if (button) openHandover(Number(button.dataset.handover));
  };
  $('cashAlerts').onclick = async event => {
    const close = event.target.closest('[data-alert-close]');
    const stop = event.target.closest('[data-alert-stop]');
    try {
      if (close) {
        const alert = dispatch.alerts.find(item => item.id === Number(close.dataset.alertClose));
        if (!alert) return;
        await api('POST', `/api/dispatch/cash-alerts/${alert.id}/close`, { reported_at: alert.reported_at });
        await loadCashAlerts();
      } else if (stop) {
        await openStopForm(await api('GET', `/api/stops/${Number(stop.dataset.alertStop)}`));
      }
    } catch (error) { toast(error.message); }
  };
  $('cancelHandover').onclick = () => $('handoverDlg').close();
  dispatchSubmit($('handoverForm'), async fields => {
    const body = { driver_id: handover.driverId, amount: fields.amount.value, received_by: fields.received_by.value.trim() };
    await api('POST', '/api/dispatch/handovers', { ...body, id: handover.id });
    $('handoverDlg').close();
    await loadCashReport();
  }, message => { $('handoverError').textContent = message; });
  dispatchSubmit($('officeForm'), async fields => {
    const data = await api('PUT', '/api/dispatch/office-phone', { phone: fields.phone.value });
    fields.phone.value = data.office_phone;
    toast(t('saved'));
  });
  dispatchSubmit($('warehouseForm'), async fields => {
    const point = await api('POST', '/api/parse-link', { url: fields.location.value });
    await api('POST', '/api/dispatch/warehouses', { name: fields.warehouse.value, lat: point.lat, lng: point.lng });
    $('warehouseForm').reset();
    await loadDispatchSettings();
  });
  $('warehouseRows').onclick = async event => {
    const button = event.target.closest('[data-delete-warehouse]');
    if (!button || !(await uiConfirm(t('remove_warehouse_q'), { danger: true, okText: t('delete') }))) return;
    try {
      await api('DELETE', `/api/dispatch/warehouses/${Number(button.dataset.deleteWarehouse)}`);
      await loadDispatchSettings();
    } catch (error) { toast(error.message); }
  };
  for (const [select, input] of [['startWarehouse', 'routeStart'], ['endWarehouse', 'routeEnd']]) {
    $(select).onchange = () => {
      const found = dispatch.warehouses.find(row => row.id === Number($(select).value));
      if (found) $(input).value = `${found.lat},${found.lng}`;
    };
    $(input).addEventListener('input', () => { $(select).value = ''; });
  }
}
