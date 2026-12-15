'use strict';
/** تشغيل التطبيق على Node: الـ API + الملفات الثابتة (الصفحات والخطوط والخريطة). */
const fs = require('node:fs');
const path = require('node:path');
const { createApp } = require('./app');

const PUBLIC = path.join(__dirname, '..', 'public');
const MOUNTS = [
  ['/vendor/exceljs/', path.dirname(require.resolve('exceljs/dist/exceljs.min.js')), 'public, max-age=2592000'],
  ['/vendor/maplibre/', path.dirname(require.resolve('maplibre-gl/dist/maplibre-gl.js')), 'public, max-age=2592000'],
  ['/vendor/maplibre-leaflet/', path.dirname(require.resolve('@maplibre/maplibre-gl-leaflet')), 'public, max-age=2592000'],
  ['/vendor/leaflet/', path.dirname(require.resolve('leaflet/dist/leaflet.js')), 'public, max-age=2592000'],
  ['/vendor/urdu/', path.dirname(require.resolve('@fontsource/noto-nastaliq-urdu/400.css')), 'public, max-age=2592000'],
  ['/vendor/cairo/', path.dirname(require.resolve('@fontsource/cairo/400.css')), 'public, max-age=2592000'],
  ['/vendor/readex/', path.dirname(require.resolve('@fontsource/readex-pro/400.css')), 'public, max-age=2592000'],
  ['/', PUBLIC, 'no-cache'],
];
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
};

async function serveStatic(pathname) {
  if (pathname === '/') pathname = '/index.html';
  if (pathname === '/admin' || pathname === '/admin/') pathname = '/admin.html';
  for (const [prefix, dir, cache] of MOUNTS) {
    if (!pathname.startsWith(prefix)) continue;
    let rel;
    try { rel = decodeURIComponent(pathname.slice(prefix.length)); } catch { return null; }
    const file = path.resolve(dir, rel);
    if (!file.startsWith(dir + path.sep)) return null;
    try {
      const st = await fs.promises.stat(file);
      if (!st.isFile()) continue;
      return new Response(require('node:stream').Readable.toWeb(fs.createReadStream(file)), {
        headers: {
          'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
          'Content-Length': String(st.size),
          'Cache-Control': cache,
        },
      });
    } catch { /* مش موجود هنا */ }
  }
  return null;
}

function createNodeHandler(opts) {
  const app = createApp(opts);
  return async (req) => {
    const { pathname } = new URL(req.url);
    if (req.method === 'GET' && !pathname.startsWith('/api/') && !pathname.startsWith('/uploads/')) {
      const res = await serveStatic(pathname);
      if (res) return res;
    }
    return app.fetch(req);
  };
}

module.exports = { createNodeHandler };
