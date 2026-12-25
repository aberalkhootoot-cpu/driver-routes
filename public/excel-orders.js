'use strict';

const excelOrders = (() => {
  const columns = ['type', 'customer_name', 'phone', 'maps_url', 'cod_amount', 'pieces', 'notes', 'external_ref'];
  const headers = {
    en: ['Type', 'Customer name', 'Phone', 'Maps link', 'Cash to collect', 'Pieces', 'Notes', 'Order reference'],
    ar: ['النوع', 'اسم العميل', 'الموبايل', 'رابط اللوكيشن', 'مبلغ التحصيل', 'عدد القطع', 'ملاحظات', 'رقم الطلب'],
    ur: ['قسم', 'گاہک کا نام', 'فون', 'نقشے کا لنک', 'وصولی کی رقم', 'پیس کی تعداد', 'نوٹس', 'آرڈر نمبر'],
  };
  const aliases = [
    ['نوع الطلب', 'stop type', 'order type'],
    ['العميل', 'الاسم', 'اسم الزبون', 'customer', 'name'],
    ['رقم الموبايل', 'رقم الهاتف', 'رقم العميل', 'الهاتف', 'جوال', 'mobile', 'mobile number', 'phone number', 'customer phone'],
    ['اللوكيشن', 'لوكيشن', 'لينك اللوكيشن', 'رابط الموقع', 'لينك الخريطة', 'رابط الخريطة', 'google maps', 'location', 'google maps link', 'map link', 'coordinates'],
    ['تحصيل', 'التحصيل', 'المبلغ', 'cod', 'cash', 'amount', 'cod amount'],
    ['القطع', 'الكمية', 'عدد الطرود', 'qty', 'quantity', 'packages'],
    ['ملاحظات السواق', 'driver notes', 'comments'],
    ['رقم الشحنة', 'مرجع الطلب', 'order id', 'order number', 'order ref', 'reference', 'ref'],
  ];

  function normalize(text) {
    return String(text).normalize('NFKC').toLowerCase()
      .replace(/[\u0640\u064b-\u065f]/g, '').replace(/[أإآ]/g, 'ا')
      .replace(/[^\p{L}\p{N}]+/gu, '');
  }
  const recognized = new Map();
  columns.forEach((field, i) => {
    for (const label of [field, ...Object.values(headers).map(values => values[i]), ...aliases[i]]) {
      recognized.set(normalize(label), field);
    }
  });

  // Which order field a pasted or typed column header names, if any.
  const headerField = (text) => recognized.get(normalize(text || ''));

  function cellText(cell, field) {
    if (field === 'maps_url') {
      if (cell.hyperlink) return cell.hyperlink.trim();
      if (cell.value?.formula) {
        const link = /^(?:=)?HYPERLINK\("((?:[^"]|"")+)"/i.exec(cell.value.formula);
        if (link) return link[1].replace(/""/g, '"').trim();
      }
    }
    const value = cell.value?.result ?? cell.value;
    if (typeof value === 'number' && (field === 'phone' || field === 'external_ref')) {
      const format = cell.numFmt?.split(';')[0];
      if (Number.isSafeInteger(value) && /^0+$/.test(format)) return String(value).padStart(format.length, '0');
    }
    return cell.text.trim();
  }

  function stopFromRow(row, fields) {
    const stop = {};
    fields.forEach((column, field) => {
      stop[field] = cellText(row.getCell(column), field);
    });
    const type = normalize(stop.type || '');
    if (['pickup', 'استلام', 'پکاپ', 'پک'].includes(type)) stop.type = 'pickup';
    else if (!type || ['delivery', 'تسليم', 'توصيل', 'ڈیلیوری', 'ڈیلیوریآرڈر'].includes(type)) stop.type = 'delivery';
    else return { row: row.number, error: 'excel_invalid_type' };
    if (!stop.customer_name || !stop.maps_url) return { row: row.number, error: 'excel_missing_row_fields' };

    if (stop.pieces) {
      const count = stop.pieces.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15));
      if (!/^\d+$/.test(count) || !Number.isSafeInteger(Number(count))) return { row: row.number, error: 'excel_invalid_pieces' };
      stop.pieces = Number(count);
    } else stop.pieces = 1;
    return { row: row.number, stop };
  }

  function readSheet(sheet) {
    let fields;
    const rows = [];
    let error;
    sheet.eachRow(row => {
      if (error) return;
      if (!fields) {
        const matches = new Map();
        let duplicate = false;
        row.eachCell((cell, column) => {
          const field = recognized.get(normalize(cellText(cell)));
          if (!field) return;
          if (matches.has(field)) duplicate = true;
          matches.set(field, column);
        });
        if (matches.size > 1 || matches.has('type')) {
          if (duplicate || !matches.has('customer_name') || !matches.has('maps_url')) {
            error = 'excel_bad_headers';
            return;
          }
          fields = matches;
          return;
        }
        fields = new Map(columns.map((name, i) => [name, i + 1]));
      }
      if (![...fields.values()].some(column => cellText(row.getCell(column), 'maps_url'))) return;
      if (rows.length === 500) {
        error = 'excel_too_many_rows';
        return;
      }
      rows.push(stopFromRow(row, fields));
    });
    return { name: sheet.name, rows, error: error || (rows.length ? '' : 'excel_empty_sheet') };
  }

  async function readWorkbook(workbook, buffer) {
    await workbook.xlsx.load(buffer, {
      ignoreNodes: ['drawing', 'picture', 'conditionalFormatting', 'dataValidations', 'extLst', 'pageSetup', 'pageMargins'],
    });
    return workbook.worksheets.filter(sheet => sheet.state === 'visible').map(readSheet);
  }

  async function writeTemplate(workbook, language) {
    const sheet = workbook.addWorksheet('Orders', {
      views: [{ state: 'frozen', ySplit: 1, rightToLeft: language !== 'en' }],
    });
    const names = headers[language] || headers.en;
    sheet.columns = names.map((header, i) => ({
      header,
      width: [15, 25, 22, 45, 20, 14, 32, 20][i],
      style: i === 2 || i === 7 ? { numFmt: '@' } : {},
    }));
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).eachCell(cell => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF963F00' } };
    });
    return workbook.xlsx.writeBuffer();
  }

  return { readWorkbook, writeTemplate, headerField };
})();
if (typeof module !== 'undefined') module.exports = excelOrders;
