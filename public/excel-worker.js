'use strict';

importScripts('/vendor/exceljs/exceljs.min.js', '/excel-orders.js');

self.onmessage = async ({ data }) => {
  try {
    const workbook = new ExcelJS.Workbook();
    if (data.template) {
      const buffer = await excelOrders.writeTemplate(workbook, data.language);
      self.postMessage({ buffer });
    } else {
      const sheets = await excelOrders.readWorkbook(workbook, data.buffer);
      self.postMessage({ sheets });
    }
  } catch {
    self.postMessage({ error: 'excel_read_error' });
  }
};
