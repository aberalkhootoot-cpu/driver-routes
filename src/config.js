'use strict';
/** الإعدادات من متغيرات البيئة (process.env على Node، أو env على Cloudflare). */
function makeConfig(env = {}) {
  return {
    // مفتاح الأوبريشن والسيستم الخارجي. لازم يتغير في التشغيل الحقيقي.
    adminApiKey: env.ADMIN_API_KEY || 'change-me',
    // osrm = مسافات بالطرق الحقيقية (مع رجوع تلقائي للخط المستقيم لو فشل) | straight = خط مستقيم فقط
    routing: env.ROUTING || 'osrm',
    osrmUrl: (env.OSRM_URL || 'https://router.project-osrm.org').replace(/\/$/, ''),
    googleMapsBrowserKey: env.GOOGLE_MAPS_BROWSER_KEY || '',
    googleMapsApiKey: env.GOOGLE_MAPS_API_KEY || '',
    webhookUrl: env.WEBHOOK_URL || '',
    depot:
      env.DEPOT_LAT && env.DEPOT_LNG ? { lat: Number(env.DEPOT_LAT), lng: Number(env.DEPOT_LNG) } : null,
    // كود الدولة لأرقام الواتساب (الإمارات = 971)
    countryCode: String(env.COUNTRY_CODE || '971'),
    // العملة (EGP, SAR, AED, KWD, QAR, OMR, BHD, PKR ...)
    currency: String(env.CURRENCY || 'AED').toUpperCase(),
    timezone: env.TZ || env.TIMEZONE || 'Asia/Dubai',
  };
}

module.exports = { makeConfig };
