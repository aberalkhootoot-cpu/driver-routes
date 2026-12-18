// Service worker بسيط: يخلّي التطبيق يتثبّت على الشاشة الرئيسية، ويفتح الصفحة حتى لو النت ضعيف.
const CACHE = 'driver-v23';
const SHELL = ['/', '/driver.js', '/driver-tracking.js', '/driver-outbox.js', '/driver.css', '/brand.css', '/maps-preview.js', '/route-map.js', '/i18n.js', '/icons.js', '/ui-dialog.js', '/vendor/cairo/400.css', '/vendor/cairo/700.css', '/vendor/cairo/900.css', '/vendor/leaflet/leaflet.js', '/vendor/leaflet/leaflet.css', '/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('driver-v') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // النت الأول، ولو مفيش نت نستخدم النسخة المحفوظة
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && SHELL.includes(url.pathname)) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request)),
  );
});
