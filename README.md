# 🚚 driver-routes — مسار السواق

أداة بسيطة جدًا:
- **الأوبريشن** يدخّل الطلبات (لينك جوجل ماب + بيانات العميل) ويحدد السواق.
- **السيستم** يرتب أحسن مسار.
- **السواق** يشوف الطلبات نقط مترقّمة على الخريطة. يدوس على أي نقطة يلاقي الاسم، والرقم، والتحصيل، وعدد القطع، والصور، وهل الطلب **تسليم 📦 ولا استلام 📥**.
- **API** كامل عشان تربطه بعد كده بالسيستم بتاعكم.

| الشاشة | الرابط |
|---|---|
| تطبيق السواق (موبايل) | `http://SERVER/` |
| لوحة الأوبريشن | `http://SERVER/admin` |

## التشغيل

نفس الكود بيشتغل بطريقتين:
- **Cloudflare Workers (الأساسي):** ببلاش ومن غير سيرفر. البيانات في D1 والصور في KV. التفاصيل في قسم "النشر على Cloudflare" تحت.
- **Node.js 22.13 أو أحدث** على أي جهاز أو سيرفر أو Docker. هنا البيانات في SQLite المدمجة في Node، والصور في فولدر `uploads/`.

على Node:
```bash
npm install
cp .env.example .env      # وغيّر ADMIN_API_KEY
ADMIN_API_KEY=xxxx npm start
npm run seed              # (اختياري، والسيرفر شغال) بيانات تجريبية: سواق 01000000000 كود 1234
```

أو بـ Docker:

```bash
docker build -t driver-routes .
docker run -d -p 3000:3000 -e ADMIN_API_KEY=xxxx -v driver-data:/app/data -v driver-uploads:/app/uploads driver-routes
```

> ⚠️ لازم يشتغل على **HTTPS** في التشغيل الحقيقي، عشان الـ GPS والكاميرا يشتغلوا على موبايل السواق.

### الإعدادات (متغيرات البيئة)

| المتغير | الافتراضي | الشرح |
|---|---|---|
| `ADMIN_API_KEY` | `change-me` | مفتاح لوحة الأوبريشن والـ API. **لازم يتغير.** |
| `PORT` | `3000` | |
| `DB_PATH` | `data/app.db` | مكان قاعدة البيانات |
| `UPLOADS_DIR` | `uploads/` | مكان الصور |
| `ROUTING` | `osrm` | `osrm` = يحسب بالطرق الحقيقية (ولو فشل يرجع للخط المستقيم تلقائيًا). `straight` = خط مستقيم بس |
| `OSRM_URL` | `https://router.project-osrm.org` | السيرفر العام للتجربة بس. للتشغيل الحقيقي يُفضّل سيرفر OSRM خاص بيكم (مجاني) |
| `GOOGLE_MAPS_API_KEY` | — | اختياري: لو اللينك فيه اسم مكان بس من غير إحداثيات |
| `WEBHOOK_URL` | — | اختياري: السيستم يبعت لكم إشعار لما حالة الطلب تتغير |
| `DEPOT_LAT` / `DEPOT_LNG` | — | اختياري: مكان المخزن (نقطة البداية الافتراضية للمسار) |
| `COUNTRY_CODE` | `20` | كود الدولة لروابط الواتساب (السعودية 966، الإمارات 971، باكستان 92) |
| `CURRENCY` | `EGP` | العملة: `EGP`, `SAR`, `AED`, `KWD`, `QAR`, `OMR`, `BHD`, `PKR` |
| `TZ` | `Africa/Cairo` | المنطقة الزمنية لتاريخ "النهارده" |

## اللغات 🌐

التطبيق بـ **3 لغات: English · العربية · اردو**.
- السواق يختار لغته من شاشة الدخول، أو من زرار اللغة اللي فوق.
- الأوبريشن يقدر يحدد لغة كل سواق من صفحة السواقين، وبتتطبق أول ما السواق يدخل.
- لوحة الأوبريشن فيها اختيار لغة كمان.
- رسايل الأخطاء من الـ API بترجع بلغة الهيدر `X-Lang: en | ar | ur` (الافتراضي العربي).
- الترجمات كلها في `public/i18n.js` (الشاشات) و `src/messages.js` (أخطاء السيرفر).

## الفكرة الأساسية: الطلب = نقطة (Stop)

كل نقطة على الخريطة ليها:

| الحقل | الشرح |
|---|---|
| `type` | **`delivery`** = تسليم للعميل، **`pickup`** = استلام من العميل |
| `customer_name`, `phone`, `address`, `notes` | بيانات العميل |
| `maps_url` **أو** `lat` + `lng` | المكان. اللينك بيتحوّل لإحداثيات تلقائيًا، حتى اللينكات المختصرة `maps.app.goo.gl` |
| `cod_amount` | مبلغ التحصيل (0 = مفيش تحصيل) |
| `pieces` | عدد القطع |
| `photos` | صور |
| `driver_id` أو `driver_phone` | السواق |
| `date` | يوم التوصيل `YYYY-MM-DD` (الافتراضي النهارده) |
| `external_ref` | رقم الطلب في السيستم بتاعكم |
| `depends_on` أو `depends_on_ref` | لو الطلب تسليم لحاجة لازم تتستلم الأول: رقم نقطة الاستلام. المسار هيخلّي الاستلام قبل التسليم دايمًا |
| `status` | `pending` مستني / `done` تم / `failed` مشكلة (ومعاها `fail_reason`) |
| `fail_reason` | كود ثابت: `no_answer` · `wrong_address` · `refused` · `postponed` · `closed`، أو نص حر لو السواق كتب سبب تاني |
| `collected_amount`, `proof_photo`, `completed_at` | السواق بيملاها وقت التسليم |
| `seq` | الترتيب في المسار |

## ترتيب المسار

- بيستخدم **OSRM** عشان يجيب أوقات السواقة الحقيقية بين كل النقط، ولو مش متاح بيستخدم المسافة المستقيمة.
- الخوارزمية: أقرب نقطة الأول، وبعدها تحسينات (2-opt و Or-opt) لحد ما مفيش تحسين تاني.
- بيحترم قاعدة **الاستلام قبل التسليم المرتبط بيه**.
- النقط اللي خلصت بتفضل في أولها، والترتيب بيتعمل للباقي بس.
- السواق يقدر يدوس **"📍 رتّب من مكاني"** عشان يرتب الباقي من مكانه الحالي.

---

## 🔌 الـ API

كل طلبات الأوبريشن والسيستم الخارجي محتاجة المفتاح:

```
X-API-Key: <ADMIN_API_KEY>
```
(أو `Authorization: Bearer <ADMIN_API_KEY>`)

الأخطاء بترجع بالشكل ده: `{ "error": "رسالة بالعربي" }`

### السواقين

| | |
|---|---|
| `GET /api/drivers` | كل السواقين |
| `POST /api/drivers` | `{ "name", "phone", "pin", "lang"?: "ar" \| "en" \| "ur" }` |
| `PATCH /api/drivers/:id` | `{ "name"?, "phone"?, "pin"?, "active"?, "lang"? }` |
| `DELETE /api/drivers/:id` | طلباته بتفضل موجودة من غير سواق |

### الطلبات

| | |
|---|---|
| `GET /api/stops?date=&driver_id=&status=&type=&external_ref=` | بحث (`driver_id=none` = من غير سواق) |
| `GET /api/stops/:id` | |
| `POST /api/stops` | JSON، أو `multipart/form-data` مع صور في حقل `photos` |
| `POST /api/stops/bulk` | `{ "stops": [ ... ] }` لحد 500. بيرجع `{ created, errors }` والأخطاء لكل صف لوحده |
| `PATCH /api/stops/:id` | تعديل أي حقل، تغيير السواق، أو `status` |
| `POST /api/stops/:id/photos` | إضافة صور (multipart `photos`) |
| `DELETE /api/stops/:id` | |
| `POST /api/parse-link` | `{ "url" }` ← `{ lat, lng, resolved_url }` |

مثال:

```bash
curl -X POST http://localhost:3000/api/stops \
  -H "X-API-Key: $KEY" -H "Content-Type: application/json" \
  -d '{
    "type": "delivery",
    "customer_name": "أحمد محمود",
    "phone": "01022223333",
    "maps_url": "https://maps.app.goo.gl/xxxx",
    "cod_amount": 450,
    "pieces": 2,
    "notes": "الدور الرابع",
    "driver_phone": "01000000000",
    "external_ref": "ORD-1001"
  }'
```

### المسار

| | |
|---|---|
| `GET /api/routes?driver_id=&date=` | المسار مترتب + ملخص (`summary`) + `google_maps_url` لأول 10 نقط |
| `POST /api/routes/optimize` | `{ "driver_id", "date"?, "start"?: { "lat", "lng" } }` |
| `PUT /api/routes/order` | ترتيب يدوي: `{ "driver_id", "date", "order": [ids...] }` |

`summary` = `{ total, pending, done, failed, deliveries, pickups, pieces, cod_expected, cod_collected }`

### تطبيق السواق (`Authorization: Bearer <token>`)

| | |
|---|---|
| `POST /api/driver/login` | `{ "phone", "pin" }` ← `{ token, driver }` |
| `GET /api/driver/route?date=` | مسار السواق |
| `POST /api/driver/route/optimize` | `{ "lat", "lng" }` ترتيب من مكانه |
| `POST /api/driver/stops/:id/done` | `collected_amount`?، `proof` (صورة)؟ |
| `POST /api/driver/stops/:id/failed` | `reason`، `proof`؟ |
| `POST /api/driver/stops/:id/undo` | رجوع لـ "مستني" |

### Webhook

لو `WEBHOOK_URL` متحدد، السيستم بيبعت `POST`:

```json
{ "event": "stop.status_changed", "at": "2026-12-11T10:00:00.000Z", "data": { "id": 5, "status": "done", "...": "..." } }
```
الأحداث: `stop.created` و `stop.status_changed`

---

## التطوير

```bash
npm run dev       # Node، بيعيد التشغيل مع أي تعديل
npm run cf:dev    # Cloudflare محليًا (D1 وKV بيتعملوا على الجهاز)، على http://127.0.0.1:8787
npm test          # الاختبارات على Node
# نفس الاختبارات على Cloudflare المحلي (محتاج .dev.vars فيه ADMIN_API_KEY=local-dev-key):
TEST_BASE_URL=http://127.0.0.1:8787 TEST_KEY=local-dev-key node --test test/api.test.js
```

```
src/
  app.js               كل الـ API (Hono)، نفس الكود لـ Node وCloudflare
  worker.js            تشغيل Cloudflare Workers
  server.js            تشغيل Node
  node-app.js          الملفات الثابتة على Node
  adapters/node.js     SQLite + فولدر الصور
  adapters/cloudflare.js  D1 + KV للصور
  schema.js            الجداول
  config.js            الإعدادات
  lib/maps-link.js     تحويل لينكات جوجل ماب لإحداثيات
  lib/optimize.js      ترتيب المسار
public/
  index.html, driver.js   تطبيق السواق (PWA)
  admin.html, admin.js    لوحة الأوبريشن
scripts/
  build-assets.js      بيجهّز dist/ للصفحات على Cloudflare
  seed.js              بيانات تجريبية عن طريق الـ API
wrangler.jsonc         إعدادات Cloudflare
```

## الخطوات الجاية المقترحة
- [ ] صلاحيات منفصلة لكل موظف أوبريشن، بدل مفتاح واحد للكل
- [ ] تتبع مكان السواق لحظيًا على لوحة الأوبريشن
- [ ] رسالة واتساب أوتوماتيك للعميل: "السواق في الطريق"
- [ ] تقرير تقفيل الوردية (الفلوس اللي مع كل سواق)
- [ ] توزيع الطلبات تلقائيًا على أكتر من سواق (VROOM)
- [ ] شغل أوفلاين كامل مع مزامنة لما النت يرجع

## النشر على Cloudflare (ببلاش، من غير سيرفر)
1. اعمل حساب على Cloudflare، وافتح **Workers & Pages** مرة عشان يتعمل لك دومين `workers.dev`.
2. من الجهاز:
   ```bash
   npx wrangler login
   npx wrangler d1 create driver-routes          # حط الـ database_id في wrangler.jsonc
   npx wrangler kv namespace create PHOTOS       # حط الـ id في wrangler.jsonc
   npx wrangler secret put ADMIN_API_KEY         # باسورد لوحة الأوبريشن
   npm run cf:deploy
   ```
3. اللينك هيبقى `https://driver-routes.<اسمك>.workers.dev`، والجداول بتتعمل لوحدها مع أول طلب.
- العملة وكود الدولة والتوقيت بيتغيروا من `vars` في `wrangler.jsonc`.
- الصور بتتصغّر على الموبايل قبل الرفع (حوالي 1600px)، فالمساحة المجانية بتكفي آلاف الصور.

## تطبيق أندرويد (APK)
فولدر `android/` فيه تطبيق أندرويد صغير بيفتح تطبيق السواق من السيرفر. فيه دعم للـ GPS والكاميرا، ولينكات الاتصال والواتساب وجوجل ماب بتتفتح في تطبيقاتها.
- أول مرة يفتح، بيطلب عنوان السيرفر (مثلًا `https://orders.example.com`). لو السيرفر مش متاح، بتظهر نفس الشاشة عشان يحاول تاني أو يغيّر العنوان.
- السيرفر لازم يكون **HTTPS** عشان الموقع يشتغل.
- البناء (من غير Android Studio):
  ```bash
  sudo apt-get install android-sdk android-sdk-platform-23 dalvik-exchange openjdk-17-jdk
  ./android/build.sh
  ```
- أول بناء بيعمل مفتاح توقيع في `android/keystore/` (مش بيترفع على git). **احتفظ بيه:** أي تحديث للتطبيق لازم يتوقّع بنفس المفتاح، وإلا السواق هيضطر يمسح التطبيق وينزّله تاني. لبناء بمفتاح موجود: `KEYSTORE=/path/release.jks KS_PASS=... ./android/build.sh`.
- لما تعمل تحديث، زوّد `versionCode` في `android/AndroidManifest.xml`.

## التشغيل على سيرفر (Oracle Cloud Always Free أو أي Ubuntu)
فولدر `deploy/` فيه كل حاجة: Docker Compose للتطبيق، وCaddy بيعمل HTTPS لوحده.
1. افتح البورتات 80 و443 في الـ Security List بتاعة الشبكة في Oracle.
2. اعمل دومين مجاني من duckdns.org ووجّهه على IP السيرفر.
3. على السيرفر:
   ```bash
   git clone https://github.com/aberalkhootoot-cpu/driver-routes.git
   cd driver-routes
   CURRENCY=EGP COUNTRY_CODE=20 bash deploy/install.sh NAME.duckdns.org
   ```
   السكربت بيثبّت Docker، ويفتح البورتات في فايروول السيرفر، ويعمل `.env` بمفتاح أدمن عشوائي، ويشغّل كل حاجة. في الآخر بيطبع لينك التطبيق ومفتاح الأدمن.
4. للتحديث بعد كده: `bash deploy/update.sh`. البيانات في `data/` والصور في `uploads/` مش بتتمسح.
