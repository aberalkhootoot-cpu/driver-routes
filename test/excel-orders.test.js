'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { readWorkbook, writeTemplate } = require('../public/excel-orders');

test('Excel import maps Arabic headers in any order and preserves Maps hyperlinks and phone zeros', async () => {
  const file = new ExcelJS.Workbook();
  const sheet = file.addWorksheet('توصيلات');
  file.addWorksheet('Old').state = 'hidden';
  sheet.addRow(['رقم الطلب', 'اسم العميل', 'رابط الموقع', 'الموبايل', 'النوع', 'مبلغ التحصيل', 'عدد القطع']);
  sheet.addRow([
    '00042', 'عميل أ', { text: 'الموقع', hyperlink: 'https://maps.google.com/?q=25.2,55.3' },
    500001234, 'استلام', 1750, '٠',
  ]);
  sheet.getCell('D2').numFmt = '0000000000';
  sheet.getRow(4).values = ['REF3', 'عميل ب', null, '0550000100', 'تسليم'];
  sheet.getRow(6).values = ['REF4', 'عميل ج', { formula: 'HYPERLINK("https://maps.google.com/?q=25.3,55.4","Site")', result: 'Site' }];
  const result = await readWorkbook(new ExcelJS.Workbook(), await file.xlsx.writeBuffer());
  assert.equal(result.length, 1);
  assert.equal(result[0].name, 'توصيلات');
  assert.deepEqual(result[0].rows.map(item => item.row), [2, 4, 6]);
  assert.deepEqual(result[0].rows[0].stop, {
    type: 'pickup', customer_name: 'عميل أ', maps_url: 'https://maps.google.com/?q=25.2,55.3',
    phone: '0500001234', cod_amount: '1750', pieces: 0, external_ref: '00042',
  });
  assert.equal(result[0].rows[1].error, 'excel_missing_row_fields');
  assert.equal(result[0].rows[2].stop.maps_url, 'https://maps.google.com/?q=25.3,55.4');
});

test('Excel import accepts a workbook without headers and rejects more than 500 rows', async () => {
  const file = new ExcelJS.Workbook();
  const sheet = file.addWorksheet('Orders');
  sheet.addRow(['Delivery', 'Test', '0500000000', '25.2,55.3', 0, 1, '', 'REF1']);
  const before = await readWorkbook(new ExcelJS.Workbook(), await file.xlsx.writeBuffer());
  assert.equal(before[0].rows[0].row, 1);
  assert.equal(before[0].rows[0].stop.external_ref, 'REF1');
  for (let i = 0; i < 500; i++) sheet.addRow(['Delivery', `Customer ${i}`, '', '25.2,55.3']);
  const after = await readWorkbook(new ExcelJS.Workbook(), await file.xlsx.writeBuffer());
  assert.equal(after[0].error, 'excel_too_many_rows');
});

test('Excel import preserves the order reference from an Order Ref column', async () => {
  const file = new ExcelJS.Workbook();
  const sheet = file.addWorksheet('Orders');
  sheet.addRow(['Type', 'Customer Name', 'Map Link', 'COD', 'Order Ref']);
  sheet.addRow(['Delivery', 'Test', '25.2,55.3', 1750, '00042']);
  const [result] = await readWorkbook(new ExcelJS.Workbook(), await file.xlsx.writeBuffer());
  assert.equal(result.rows[0].stop.external_ref, '00042');
});

test('Excel template formats phone numbers and references as text and has no sample orders', async () => {
  const buffer = await writeTemplate(new ExcelJS.Workbook(), 'ar');
  const workbook = await new ExcelJS.Workbook().xlsx.load(buffer);
  assert.equal(workbook.worksheets[0].getColumn(3).numFmt, '@');
  assert.equal(workbook.worksheets[0].getColumn(8).numFmt, '@');
  assert.equal((await readWorkbook(new ExcelJS.Workbook(), buffer))[0].error, 'excel_empty_sheet');
});
