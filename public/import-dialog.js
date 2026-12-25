'use strict';

function initImportDialog() {
  const dlg = $('importDlg');
  const fileInput = $('excelFile');
  const sheetPicker = $('excelSheet');
  const paste = $('importText');
  const importButton = $('doImport');
  const result = $('importResult');
  const drop = $('excelDrop');
  let importFile;
  let target;
  let sheets = [];
  let reading = false;
  let importing = false;
  let fileVersion = 0;

  function excelTask(message, transfer = []) {
    return new Promise((resolve, reject) => {
      const worker = new Worker('/excel-worker.js');
      const timer = setTimeout(() => finish(reject, new Error('excel_read_timeout')), 20000);
      function finish(callback, data) {
        clearTimeout(timer);
        worker.terminate();
        callback(data);
      }
      worker.onerror = () => finish(reject, new Error('excel_read_error'));
      worker.onmessage = ({ data }) => {
        if (data.error) finish(reject, new Error(data.error));
        else finish(resolve, data);
      };
      try { worker.postMessage(message, transfer); } catch (error) { finish(reject, error); }
    });
  }

  function selectSheet() {
    return sheets[Number(sheetPicker.value)];
  }

  function selectedRows() {
    if (importFile) {
      const sheet = selectSheet();
      return sheet && !sheet.error ? sheet.rows : [];
    }
    return parsePastedRows(paste.value);
  }

  function renderPreview() {
    const rows = reading ? [] : selectedRows();
    const limit = 5;
    $('excelPreview').classList.toggle('hidden', !rows.length);
    $('excelPreviewRows').innerHTML = rows.slice(0, limit).map(item => {
      const number = `<span class="excel-row-no"><bdi>#${item.row}</bdi></span>`;
      if (item.error) return `<li>${number}<span class="bad">${esc(t(item.error))}</span></li>`;
      const stop = item.stop;
      const amount = String(stop.cod_amount ?? '').trim() || '0';
      const reference = [t(stop.type), stop.external_ref].filter(Boolean).map(value => `<bdi>${esc(value)}</bdi>`).join(' · ');
      return `<li>${number}
        <div><strong>${esc(stop.customer_name || '—')}</strong><br><small>${reference}</small></div>
        <div class="excel-value"><small>${esc(t('th_cash'))}</small> <bdi>${esc(amount)} ${esc(CURRENCY)}</bdi></div>
      </li>`;
    }).join('');
    $('excelPreviewMore').textContent = rows.length > limit ? t('excel_preview_more', { n: rows.length - limit }) : '';
  }

  function showTarget() {
    const driverId = currentDriverId();
    const date = $('date').value || st.today;
    target = { driverId, date };
    $('excelTargetDriver').textContent = driverId ? st.drivers.find(driver => driver.id === driverId)?.name || `#${driverId}` : t('unassigned');
    $('excelTargetDate').textContent = date || '—';
  }

  function updateInputState() {
    const sheet = selectSheet();
    importButton.disabled = importing || reading || !target?.date || (importFile
      ? !sheet || !!sheet.error || !sheet.rows.some(row => row.stop)
      : !paste.value.trim());
    $('excelSheetLabel').classList.toggle('hidden', sheets.length < 2);
    $('clearExcel').classList.toggle('hidden', !importFile);
    $('clearExcel').disabled = importing;
    $('pickExcel').disabled = importing;
    sheetPicker.disabled = importing;
    paste.disabled = importing || !!importFile;
    $('cancelImport').disabled = importing;
    renderPreview();
  }

  function renderFile() {
    const sheet = selectSheet();
    $('excelName').textContent = importFile?.name || '';
    $('excelSummary').textContent = reading ? t('excel_reading') : sheet && !sheet.error
      ? t('excel_ready', { sheet: sheet.name, n: sheet.rows.length }) : '';
    updateInputState();
  }

  function renderResult({ created, skipped, errors = [], problem = '', progress = '' }) {
    const output = [];
    if (created !== undefined) output.push(`<div class="ok">${esc(t('imp_ok', { n: created }))}</div>`);
    if (skipped) output.push(`<div class="muted">${esc(t('imp_skipped', { n: skipped }))}</div>`);
    if (progress) output.push(`<div class="muted">${esc(progress)}</div>`);
    if (problem) output.push(`<div class="bad">${esc(problem)}</div>`);
    for (const item of errors) {
      output.push(`<div class="bad">${esc(t('imp_row', { n: item.row, e: item.error }))}</div>`);
    }
    result.innerHTML = output.join('');
  }

  function resetFile() {
    fileVersion++;
    reading = false;
    importFile = null;
    sheets = [];
    fileInput.value = '';
    sheetPicker.replaceChildren();
    renderFile();
  }

  function showSelectedSheet() {
    renderFile();
    const sheet = selectSheet();
    if (sheet?.error) renderResult({ problem: t(sheet.error) });
    else renderResult({ errors: sheet?.rows.filter(row => row.error).map(row => ({ row: row.row, error: t(row.error) })) });
  }

  async function loadFile(file) {
    if (!file || importing) return;
    resetFile();
    const version = fileVersion;
    importFile = file;
    $('importPaste').open = false;
    if (!/\.xlsx$/i.test(file.name) || file.size > 4 * 1024 * 1024) {
      renderResult({ problem: t('excel_file_type') });
      renderFile();
      return;
    }

    reading = true;
    renderResult({});
    renderFile();
    try {
      const buffer = await file.arrayBuffer();
      const parsed = await excelTask({ buffer }, [buffer]);
      if (version !== fileVersion) return;
      sheets = parsed.sheets;
      sheetPicker.replaceChildren(...sheets.map((sheet, index) => new Option(sheet.name, String(index))));
      const first = sheets.findIndex(sheet => !sheet.error && sheet.rows.some(row => row.stop));
      sheetPicker.value = String(Math.max(0, first));
      if (!sheets.length) renderResult({ problem: t('excel_empty_sheet') });
    } catch (error) {
      if (version === fileVersion) {
        renderResult({ problem: t(error.message === 'excel_read_timeout' ? 'excel_read_timeout' : 'excel_read_error') });
      }
    } finally {
      if (version === fileVersion) {
        reading = false;
        if (sheets.length) showSelectedSheet();
        else renderFile();
      }
    }
  }

  function parsePastedRows(text) {
    const rows = text.split(/\r?\n/).flatMap((line, index) => {
      if (!line.trim()) return [];
      const fields = line.includes('\t')
        ? line.split('\t').map(field => field.trim().replace(/^"|"$/g, ''))
        : [...(',' + line).matchAll(/,\s*(?:"((?:[^"]|"")*)"\s*|([^,]*))/g)]
            .map(([, quoted, plain]) => quoted === undefined ? plain.trim() : quoted.replace(/""/g, '"'));
      return [{ row: index + 1, fields }];
    });
    const order = ['type', 'customer_name', 'phone', 'maps_url', 'cod_amount', 'pieces', 'notes', 'external_ref'];
    // A header row (in any of the 3 languages) decides the columns, like an Excel file.
    let columns = null;
    if (rows.length) {
      const found = new Map();
      rows[0].fields.forEach((field, i) => {
        const name = excelOrders.headerField(field);
        if (name && !found.has(name)) found.set(name, i);
      });
      if (found.size > 1 && found.has('customer_name') && found.has('maps_url')) { columns = found; rows.shift(); }
    }
    if (!columns && rows.length && /النوع|type|قسم/i.test(rows[0].fields[0])) rows.shift();
    const looksLikeLocation = (value) => /https?:\/\/|^\s*-?[\d٠-٩]{1,3}[.٫][\d٠-٩]+\s*[,،]\s*-?[\d٠-٩]{1,3}[.٫][\d٠-٩]+/.test(value || '');
    return rows.map(({ row, fields }) => {
      let get;
      if (columns) get = (name) => (columns.has(name) ? fields[columns.get(name)] : '');
      else {
        // No header and no type column: the link sits one place earlier.
        const shift = !looksLikeLocation(fields[3]) && looksLikeLocation(fields[2]) ? -1 : 0;
        get = (name) => fields[order.indexOf(name) + shift];
      }
      const pieces = String(get('pieces') ?? '').replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15)).trim();
      return {
        row,
        stop: {
          type: /استلام|pickup|پک/i.test(get('type') || '') ? 'pickup' : 'delivery',
          customer_name: get('customer_name'), phone: get('phone'), maps_url: get('maps_url'), cod_amount: get('cod_amount') || 0,
          pieces: /^\d+$/.test(pieces) ? Number(pieces) : 1, notes: get('notes'), external_ref: get('external_ref'),
        },
      };
    });
  }

  async function upload(rows, { date, driverId }) {
    let created = 0;
    let skipped = 0;
    let problem = '';
    const errors = rows.filter(row => row.error).map(row => ({ row: row.row, error: t(row.error) }));
    const valid = rows.filter(row => row.stop);
    // Keep short Maps URL redirects within the per-request fetch budget.
    const batchSize = 6;
    for (let offset = 0; offset < valid.length; offset += batchSize) {
      const chunk = valid.slice(offset, offset + batchSize);
      const stops = chunk.map(({ stop }) => ({ ...stop, date, driver_id: driverId }));
      renderResult({ created, skipped, errors, progress: t('excel_progress', { done: offset, total: valid.length }) });
      let response;
      try {
        response = await api('POST', '/api/stops/bulk', { stops });
      } catch (error) {
        if (Array.isArray(error.data?.errors)) response = error.data;
        else {
          problem = t('excel_interrupted', { row: chunk[0].row, message: error.message });
          break;
        }
      }
      created += response.created.length;
      skipped += response.skipped.length;
      errors.push(...response.errors.map(item => ({ row: chunk[item.index].row, error: item.error })));
    }
    errors.sort((a, b) => a.row - b.row);
    renderResult({ created, skipped, errors, problem, progress: !problem && !created && !skipped && !errors.length ? t('excel_empty_sheet') : '' });
    if (!errors.length && !problem) {
      paste.value = '';
      resetFile();
    }
    result.scrollIntoView({ block: 'nearest' });
    if (created || problem) await loadStops().catch(error => toast(error.message));
  }

  $('importBtn').onclick = () => {
    showTarget();
    renderResult({});
    $('importPaste').open = !!paste.value.trim();
    updateInputState();
    dlg.showModal();
  };
  $('cancelImport').onclick = () => dlg.close();
  dlg.addEventListener('cancel', event => { if (importing) event.preventDefault(); });
  dlg.addEventListener('close', resetFile);
  $('pickExcel').onclick = () => fileInput.click();
  $('clearExcel').onclick = () => { resetFile(); renderResult({}); };
  fileInput.onchange = () => { void loadFile(fileInput.files[0]); };
  sheetPicker.onchange = showSelectedSheet;
  paste.oninput = updateInputState;
  drop.addEventListener('dragover', event => {
    event.preventDefault();
    if (!importing) drop.classList.add('dragging');
  });
  drop.addEventListener('dragleave', event => { if (!drop.contains(event.relatedTarget)) drop.classList.remove('dragging'); });
  drop.addEventListener('drop', event => {
    event.preventDefault();
    drop.classList.remove('dragging');
    void loadFile(event.dataTransfer.files[0]);
  });
  $('excelTemplate').onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const { buffer } = await excelTask({ template: true, language: LANG });
      const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const link = document.createElement('a');
      link.download = 'driver-routes-orders.xlsx';
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { toast(t('excel_read_error')); }
    finally { button.disabled = false; }
  };

  $('importForm').onsubmit = async event => {
    event.preventDefault();
    if (importButton.disabled) return;
    const rows = selectedRows();
    if (!rows?.length || rows.length > 500) {
      renderResult({ problem: t(rows?.length > 500 ? 'excel_too_many_rows' : 'excel_empty_sheet') });
      return;
    }
    importing = true;
    updateInputState();
    try { await upload(rows, target); }
    catch (error) { renderResult({ problem: error.message }); }
    finally { importing = false; updateInputState(); }
  };
}
