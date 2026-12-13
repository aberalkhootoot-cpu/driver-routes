// Service worker بسيط: يخلّي التطبيق يتثبّت على الشاشة الرئيسية، ويفتح الصفحة حتى لو النت ضعيف.
const CACHE = 'driver-v6';
const SHELL = ['/', '/driver.js', '/driver.css', '/i18n.js', '/icons.js', '/vendor/readex/400.css', '/vendor/readex/500.css', '/vendor/readex/600.css', '/vendor/readex/700.css', '/vendor/leaflet/leaflet.js', '/vendor/leaflet/leaflet.css', '/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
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
