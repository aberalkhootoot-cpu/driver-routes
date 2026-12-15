# driver-routes

**A simple delivery and pickup app for drivers.** Paste Google Maps links, get the best route, and send it to the driver's phone.

![Driver app in English, Arabic and Urdu](docs/screenshots/hero.png)

- **Operations** add stops from Google Maps links, with the customer's name, phone, cash to collect, number of pieces and photos, then assign a driver.
- **The system** sorts the stops into the best route.
- **The driver** sees numbered stops on a map. Each stop says clearly whether it is a **delivery** (give to customer) or a **pickup** (take from customer), and how much cash to collect.
- **A full REST API** lets you connect your own system later.
- **3 languages:** English, Arabic and Urdu.

| Screen | URL |
|---|---|
| Driver app (phone) | `https://YOUR-SERVER/` |
| Operations dashboard | `https://YOUR-SERVER/admin` |

---

## Screenshots

### Driver app

Built for drivers who don't read much: big buttons, colors and icons, and as few words as possible.

| Sign in | Delivery with cash | Pickup | Report a problem |
|:---:|:---:|:---:|:---:|
| <img src="docs/screenshots/driver-login.png" width="200"> | <img src="docs/screenshots/driver-delivery.png" width="200"> | <img src="docs/screenshots/driver-pickup.png" width="200"> | <img src="docs/screenshots/driver-problem.png" width="200"> |

- **Blue = delivery, purple = pickup.** The color and the arrow show the type before the driver reads anything.
- **Cash to collect** is in a large orange box. Stops with cash also have a coin badge on the map.
- **Call, WhatsApp and Go** buttons. Go opens Google Maps with directions.
- **Slide to complete**, so a stop can't be marked done by an accidental tap. When there is cash, the app asks how much was collected. A proof photo is optional.
- **Problem reasons are icons** (no answer, wrong address, refused, postponed, closed, other). No typing needed.
- **"Sort from my location"** reorders the remaining stops from where the driver is now.

### Operations dashboard

![Operations dashboard](docs/screenshots/ops-dashboard.png)

- Today's stops in route order, with a live summary: deliveries, pickups, done, problems, pieces, and cash collected against cash expected.
- **Best route** asks for the starting point and final destination (or return to start), saves them for that driver and date, and **Open in Google Maps** for the whole route.
- **Paste from Excel** to add many stops at once.
- Move a stop to another driver from the table.
- Manage drivers, and set each driver's language.

<details>
<summary>Adding a stop</summary>

![New stop form](docs/screenshots/ops-new-stop.png)

Paste any Google Maps link, short `maps.app.goo.gl` links included, and press **Check** to confirm the location.
</details>

---

Use **Import Excel** to drag an `.xlsx` workbook into the dashboard or choose it from the file picker. Download the included template for column names and text formatting for phone and reference numbers. Select the worksheet if the workbook has multiple tabs. Up to 500 order rows can be imported at once for the driver and date selected in the dashboard. The import reports invalid spreadsheet row numbers and skips duplicates on retry. Pasting rows is still available in the same dialog.

In **Settings**, save the office phone and warehouses by name. The route dialog can select a saved warehouse as either endpoint. The stop table can reorder pending stops for one driver and filter or reschedule stops that need follow-up.

Use **Cash** to review mismatch reports and record the amount actually received from a driver with the recipient’s name. The daily report includes the cumulative balance carried from previous days and exports as an Excel-compatible CSV. The driver's amount must still match the order before confirmation.

After a successful online load, the driver can reopen the latest route for the same local day and queue stop updates offline. Map tiles, fresh directions and reports to the office require a connection.

## How it works

Each stop on the map is one **stop**:

| Field | Meaning |
|---|---|
| `type` | **`delivery`** = give to customer, **`pickup`** = take from customer |
| `customer_name`, `phone`, `address`, `notes` | Customer details |
| `maps_url` **or** `lat` + `lng` | Location. Links are converted to coordinates automatically, short links included |
| `cod_amount` | Cash to collect (0 = none) |
| `pieces` | Number of pieces |
| `photos` | Photos |
| `driver_id` or `driver_phone` | Assigned driver |
| `date` | Delivery day, `YYYY-MM-DD` (default: today) |
| `external_ref` | The order number in your own system |
| `depends_on` or `depends_on_ref` | Links a delivery to the pickup it needs. The route always puts the pickup first |
| `status` | `pending`, `done` or `failed` |
| `fail_reason` | `no_answer` · `wrong_address` · `refused` · `postponed` · `closed`, or free text |
| `collected_amount`, `proof_photo`, `completed_at` | Filled in by the driver |
| `seq` | Position in the route |

**Route sorting**
- Uses real driving times from **OSRM**, and falls back to straight-line distance if OSRM is unavailable.
- Nearest stop first, then improved with 2-opt and Or-opt until nothing gets shorter.
- A pickup always comes before the delivery that depends on it.
- Finished stops stay at the top; only the remaining stops are reordered.

**Languages**
- The driver picks a language on the sign-in screen or from the top bar. Operations can also set each driver's language.
- API errors follow the `X-Lang: en | ar | ur` header (default Arabic).
- Translations live in `public/i18n.js` (screens) and `src/messages.js` (server errors).

---

## Run it

The same code runs in two ways:

- **Cloudflare Workers** (main setup): free, no server to look after. Data is stored in D1 and photos in KV.
- **Node.js 22.13+** on any machine, server or Docker. Data is stored in SQLite and photos in `uploads/`.

### Deploy to Cloudflare (automatic)

Every push to `main` deploys through GitHub Actions. Do this once:

1. Create a Cloudflare API token: **dash.cloudflare.com/profile/api-tokens** → **Create Token** → **Edit Cloudflare Workers** template → under Permissions add **Account · D1 · Edit** → create, and copy the token.
2. In this repo, open **Settings → Secrets and variables → Actions** and add:
   - `CLOUDFLARE_API_TOKEN`: the token from step 1.
   - `ADMIN_API_KEY`: the password for the operations dashboard (8+ characters).
3. Push to `main`, or run the **Deploy to Cloudflare** workflow by hand.

The first run creates the database and photo storage. The app link is printed in the **Deploy** step of the run, like `https://driver-routes.<name>.workers.dev`.

Currency, country code and time zone are set under `vars` in `wrangler.jsonc`.

<details>
<summary>Deploy from your own computer instead</summary>

```bash
npx wrangler login
npx wrangler d1 create driver-routes          # put the database_id in wrangler.jsonc
npx wrangler kv namespace create PHOTOS       # put the id in wrangler.jsonc
npx wrangler secret put ADMIN_API_KEY
npm run cf:deploy
```
</details>

### Run with Node

```bash
npm install
cp .env.example .env      # then change ADMIN_API_KEY
npm start
npm run seed              # optional, with the server running: demo driver 01000000000, PIN 1234
```

Or with Docker:

```bash
docker build -t driver-routes .
docker run -d -p 3000:3000 -e ADMIN_API_KEY=xxxx \
  -v driver-data:/app/data -v driver-uploads:/app/uploads driver-routes
```

> **Use HTTPS in production.** Phones only allow GPS and the camera on HTTPS sites.

<details>
<summary>Run on your own server (Oracle Cloud Always Free or any Ubuntu)</summary>

The `deploy/` folder has Docker Compose for the app, plus Caddy for automatic HTTPS.

1. Open ports 80 and 443 (in Oracle: the network's Security List).
2. Point a domain at the server's IP. A free one from duckdns.org works.
3. On the server:
   ```bash
   git clone https://github.com/aberalkhootoot-cpu/driver-routes.git
   cd driver-routes
   CURRENCY=AED COUNTRY_CODE=971 bash deploy/install.sh NAME.duckdns.org
   ```
   The script installs Docker, opens the firewall, creates `.env` with a random admin key, and starts everything. It prints the app link and the admin key at the end.
4. To update later: `bash deploy/update.sh`. Data in `data/` and photos in `uploads/` are kept.
</details>

### Settings

| Variable | Default | Meaning |
|---|---|---|
| `ADMIN_API_KEY` | `change-me` | Password for the dashboard and the API. **Change it.** |
| `PORT` | `3000` | Node only |
| `DB_PATH` | `data/app.db` | Node only: database file |
| `UPLOADS_DIR` | `uploads/` | Node only: photo folder |
| `ROUTING` | `osrm` | `osrm` = real roads, with a straight-line fallback. `straight` = straight lines only |
| `OSRM_URL` | `https://router.project-osrm.org` | The public demo server. For real use, run your own OSRM (free) |
| `GOOGLE_MAPS_API_KEY` | — | Optional: for links that hold only a place name, no coordinates |
| `GEOAPIFY_ROUTING_KEY` | — | Optional server-side key for drawing the saved route along roads. Set it as a Worker secret on Cloudflare. The OpenFreeMap basemap works without a key. |
| `WEBHOOK_URL` | — | Optional: notifies your system when a stop changes |
| `DEPOT_LAT` / `DEPOT_LNG` | — | Optional: default starting point for routes |
| `COUNTRY_CODE` | `971` | Used for WhatsApp links (Saudi Arabia 966, UAE 971, Pakistan 92) |
| `CURRENCY` | `AED` | `EGP`, `SAR`, `AED`, `KWD`, `QAR`, `OMR`, `BHD`, `PKR` |
| `TZ` | `Asia/Dubai` | Time zone that decides what "today" means |

---

## API

Operations and external systems send the admin key:

```
X-API-Key: <ADMIN_API_KEY>
```
or `Authorization: Bearer <ADMIN_API_KEY>`. Errors look like `{ "error": "message" }`.

### Drivers

| | |
|---|---|
| `GET /api/drivers` | List drivers |
| `POST /api/drivers` | `{ "name", "phone", "pin", "lang"?: "ar" \| "en" \| "ur" }` |
| `PATCH /api/drivers/:id` | `{ "name"?, "phone"?, "pin"?, "active"?, "lang"? }` |
| `DELETE /api/drivers/:id` | The driver's stops are kept, unassigned |

### Stops

| | |
|---|---|
| `GET /api/stops?date=&driver_id=&status=&type=&external_ref=` | Search (`driver_id=none` = unassigned) |
| `GET /api/stops/:id` | One stop |
| `POST /api/stops` | JSON, or `multipart/form-data` with images in `photos` |
| `POST /api/stops/bulk` | `{ "stops": [ ... ] }`, up to 500. Returns `{ created, errors }` with errors per row |
| `PATCH /api/stops/:id` | Change any field, the driver, or `status` |
| `POST /api/stops/:id/photos` | Add photos (multipart `photos`) |
| `DELETE /api/stops/:id` | Delete. Refused (409) if the stop has cash history or a linked stop |
| `DELETE /api/stops/:id?force=1&confirm=:id` | Permanent delete: removes the stop and its cash record, so the amount leaves the driver's cash balance. `confirm` must repeat the stop id |
| `POST /api/parse-link` | `{ "url" }` → `{ lat, lng, resolved_url }` |

Example:

```bash
curl -X POST https://YOUR-SERVER/api/stops \
  -H "X-API-Key: $KEY" -H "Content-Type: application/json" \
  -d '{
    "type": "delivery",
    "customer_name": "Ahmed Mahmoud",
    "phone": "01022223333",
    "maps_url": "https://maps.app.goo.gl/xxxx",
    "cod_amount": 450,
    "pieces": 2,
    "notes": "4th floor",
    "driver_phone": "01000000000",
    "external_ref": "ORD-1001"
  }'
```

### Routes

| | |
|---|---|
| `GET /api/routes?driver_id=&date=` | The sorted route, a `summary`, and a `google_maps_url` for the first 10 stops |
| `POST /api/routes/optimize` | `{ "driver_id", "date"?, "start": { "lat", "lng" }, "end": { "lat", "lng" } }` |
| `PUT /api/routes/order` | Manual order: `{ "driver_id", "date", "order": [ids...] }` |

`summary` = `{ total, pending, done, failed, deliveries, pickups, pieces, cod_expected, cod_collected }`

### Driver app (`Authorization: Bearer <token>`)

| | |
|---|---|
| `POST /api/driver/login` | `{ "phone", "pin" }` → `{ token, driver }` |
| `GET /api/driver/route?date=` | The driver's route |
| `POST /api/driver/route/optimize` | `{ "lat", "lng" }`: sort from the current location to the saved destination |
| `POST /api/driver/stops/:id/done` | `collected_amount` (required for cash stops, enter 0 if nothing was collected), `proof` (image)? |
| `POST /api/driver/stops/:id/failed` | `reason`, `proof`? |
| `POST /api/driver/stops/:id/undo` | Back to pending |

### Webhook

If `WEBHOOK_URL` is set, the app sends a `POST` like this:

```json
{ "event": "stop.status_changed", "at": "2026-12-11T10:00:00.000Z", "data": { "id": 5, "status": "done", "...": "..." } }
```
Events: `stop.created` and `stop.status_changed`.

---

## Android app (APK)

`android/` holds a small Android app that opens the driver app from your server, with GPS and camera support. Call, WhatsApp and Google Maps links open in their own apps.

- On first launch it asks for the server address, such as `https://orders.example.com`. The server must use HTTPS.
- The design is loaded from the server, so design updates reach drivers without a new APK.
- Drivers use **Share location** to send their current position to the Operations dashboard during the trip. Android 6+ uses a foreground location service with an ongoing notification and a **Stop sharing** action. Start from the open driver app and grant location and notifications when prompted.
- The Android service continues with the screen locked while the device allows location and networking. The dashboard marks the last fix as stale after 90 seconds or when sharing stops. A force-stop or reboot requires starting sharing again.
- With Android SDK Platform 34, Android Build Tools, and JDK 17+ installed, build it without Android Studio:
  ```bash
  ./android/build.sh
  ```
- The first build creates a signing key in `android/keystore/`, which is not committed. **Keep it safe:** every update must be signed with the same key, or drivers have to uninstall and reinstall. To build with an existing key: `KEYSTORE=/path/release.jks KS_PASS=... ./android/build.sh`.
- Raise `versionCode` in `android/AndroidManifest.xml` for each update.

---

## Development

```bash
npm run dev       # Node, restarts on changes
npm run cf:dev    # Cloudflare locally (local D1 and KV), at http://127.0.0.1:8787
npm test          # tests on Node
# the same API tests against local Cloudflare (needs .dev.vars with ADMIN_API_KEY=local-dev-key):
TEST_BASE_URL=http://127.0.0.1:8787 TEST_KEY=local-dev-key node --test test/api.test.js
```

```
src/
  app.js                  the whole API (Hono), shared by Node and Cloudflare
  worker.js               Cloudflare Workers entry
  server.js               Node entry
  node-app.js             static files on Node
  adapters/node.js        SQLite + photo folder
  adapters/cloudflare.js  D1 + KV for photos
  schema.js               tables
  config.js               settings
  lib/maps-link.js        Google Maps link → coordinates
  lib/optimize.js         route sorting
public/
  index.html, driver.js   driver app (PWA)
  admin.html, admin.js    operations dashboard
scripts/
  build-assets.js         builds dist/ for Cloudflare
  cf-provision.js         creates the D1 database and KV store on first deploy
  seed.js                 demo data through the API
deploy/                   Docker Compose + Caddy for your own server
android/                  Android wrapper app
wrangler.jsonc            Cloudflare settings
```

## Ideas for later

- [ ] Separate logins for each operations user, instead of one shared key
- [ ] Live driver location on the dashboard
- [ ] Automatic WhatsApp message to the customer: "your driver is on the way"
- [ ] Automatic assignment across several drivers (VROOM)
