'use strict';
// بيانات تجريبية: سواق + طلبات في القاهرة لتاريخ النهارده
// التشغيل: npm run seed
const config = require('../src/config');
const { openDb } = require('../src/db');
const { todayIn } = require('../src/app');

const db = openDb(config.dbPath);
const date = todayIn(process.env.TZ || 'Africa/Cairo');

let driver = db.prepare('SELECT * FROM drivers WHERE phone = ?').get('01000000000');
if (!driver) {
  const r = db.prepare('INSERT INTO drivers (name, phone, pin) VALUES (?, ?, ?)').run('سواق تجريبي', '01000000000', '1234');
  driver = { id: Number(r.lastInsertRowid) };
}

const stops = [
  ['pickup', 'مخزن المورد - العباسية', '01011112222', 30.0726, 31.2830, 0, 6, 'استلام 6 قطع من المخزن'],
  ['delivery', 'أحمد محمود', '01022223333', 30.0561, 31.2394, 450, 2, 'الدور الرابع شقة 12'],
  ['delivery', 'منى السيد', '01033334444', 30.0131, 31.2089, 0, 1, 'مدفوع أونلاين'],
  ['delivery', 'كريم حسن', '01044445555', 30.0866, 31.3256, 1200, 3, 'كلّمه قبل ما توصل بربع ساعة'],
  ['pickup', 'سارة علي (مرتجع)', '01055556666', 30.0444, 31.2357, 0, 1, 'استلام مرتجع'],
  ['delivery', 'محمد إبراهيم', '01066667777', 29.9792, 31.1342, 300, 1, ''],
  ['delivery', 'هبة عادل', '01077778888', 30.1050, 31.3700, 780, 4, 'جنب الصيدلية'],
];

const ins = db.prepare(`INSERT INTO stops (type, customer_name, phone, lat, lng, cod_amount, pieces, notes, driver_id, date, external_ref, depends_on)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
let pickupId = null;
stops.forEach((s, i) => {
  const r = ins.run(...s, driver.id, date, `DEMO-${i + 1}`, s[0] === 'delivery' && i === 1 ? pickupId : null);
  if (i === 0) pickupId = Number(r.lastInsertRowid);
});

console.log(`✅ اتضاف ${stops.length} طلب لتاريخ ${date}`);
console.log('   دخول السواق: الرقم 01000000000 والكود 1234');
