'use strict';
// بيانات تجريبية: سواق + طلبات في القاهرة لتاريخ النهارده، عن طريق الـ API.
// التشغيل (والسيرفر شغال): npm run seed
// على سيرفر تاني: BASE_URL=https://... ADMIN_API_KEY=... npm run seed
const base = (process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
const key = process.env.ADMIN_API_KEY || 'change-me';

async function api(method, url, body) {
  const res = await fetch(base + url, {
    method, headers: { 'Content-Type': 'application/json', 'X-API-Key': key }, body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${data?.error || ''}`);
  return data;
}

(async () => {
  const { today } = await api('GET', '/api/me');
  const drivers = await api('GET', '/api/drivers');
  const driver = drivers.find((d) => d.phone === '01000000000')
    || await api('POST', '/api/drivers', { name: 'سواق تجريبي', phone: '01000000000', pin: '1234' });

  const rows = [
    ['pickup', 'مخزن المورد - العباسية', '01011112222', 30.0726, 31.2830, 0, 6, 'استلام 6 قطع من المخزن'],
    ['delivery', 'أحمد محمود', '01022223333', 30.0561, 31.2394, 450, 2, 'الدور الرابع شقة 12'],
    ['delivery', 'منى السيد', '01033334444', 30.0131, 31.2089, 0, 1, 'مدفوع أونلاين'],
    ['delivery', 'كريم حسن', '01044445555', 30.0866, 31.3256, 1200, 3, 'كلّمه قبل ما توصل بربع ساعة'],
    ['pickup', 'سارة علي (مرتجع)', '01055556666', 30.0444, 31.2357, 0, 1, 'استلام مرتجع'],
    ['delivery', 'محمد إبراهيم', '01066667777', 29.9792, 31.1342, 300, 1, ''],
    ['delivery', 'هبة عادل', '01077778888', 30.1050, 31.3700, 780, 4, 'جنب الصيدلية'],
  ];
  const stops = rows.map(([type, customer_name, phone, lat, lng, cod_amount, pieces, notes], i) => ({
    type, customer_name, phone, lat, lng, cod_amount, pieces, notes, driver_id: driver.id, date: today,
    external_ref: `DEMO-${today}-${i + 1}`, ...(i === 1 ? { depends_on_ref: `DEMO-${today}-1` } : {}),
  }));
  const r = await api('POST', '/api/stops/bulk', { stops });
  console.log(`✅ اتضاف ${r.created.length} طلب لتاريخ ${today}`);
  console.log('   دخول السواق: الرقم 01000000000 والكود 1234');
})().catch((e) => { console.error(e.message); process.exit(1); });
