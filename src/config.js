'use strict';
const path = require('node:path');

const root = path.join(__dirname, '..');

const config = {
  port: Number(process.env.PORT || 3000),
  // مفتاح الأوبريشن والسيستم الخارجي. لازم يتغير في التشغيل الحقيقي.
  adminApiKey: process.env.ADMIN_API_KEY || 'change-me',
  dbPath: process.env.DB_PATH || path.join(root, 'data', 'app.db'),
  uploadsDir: process.env.UPLOADS_DIR || path.join(root, 'uploads'),
  // osrm = مسافات بالطرق الحقيقية (مع رجوع تلقائي للخط المستقيم لو فشل) | straight = خط مستقيم فقط
  routing: process.env.ROUTING || 'osrm',
  osrmUrl: (process.env.OSRM_URL || 'https://router.project-osrm.org').replace(/\/$/, ''),
  googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || '',
  webhookUrl: process.env.WEBHOOK_URL || '',
  depot:
    process.env.DEPOT_LAT && process.env.DEPOT_LNG
      ? { lat: Number(process.env.DEPOT_LAT), lng: Number(process.env.DEPOT_LNG) }
      : null,
  // كود الدولة لأرقام الواتساب (مصر = 20)
  countryCode: process.env.COUNTRY_CODE || '20',
  // العملة (EGP, SAR, AED, KWD, QAR, OMR, BHD, PKR ...)
  currency: (process.env.CURRENCY || 'EGP').toUpperCase(),
};

module.exports = config;
