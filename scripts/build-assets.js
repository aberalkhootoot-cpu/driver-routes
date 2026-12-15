'use strict';
// بيجهّز فولدر dist/ للصفحات اللي Cloudflare بيعرضها: public/ + الخريطة + الخطوط.
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'dist');
fs.rmSync(out, { recursive: true, force: true });

fs.cpSync(path.join(root, 'public'), out, { recursive: true });
const vendor = {
  leaflet: path.dirname(require.resolve('leaflet/dist/leaflet.js')),
  cairo: path.dirname(require.resolve('@fontsource/cairo/400.css')),
  readex: path.dirname(require.resolve('@fontsource/readex-pro/400.css')),
  urdu: path.dirname(require.resolve('@fontsource/noto-nastaliq-urdu/400.css')),
};
for (const [name, dir] of Object.entries(vendor)) {
  fs.cpSync(dir, path.join(out, 'vendor', name), {
    recursive: true,
    filter: (src) => !/\.(md|json|scss|map|mjs|ts)$/i.test(src) && !/LICENSE|README/i.test(path.basename(src)),
  });
}
const vendorFiles = {
  'exceljs/exceljs.min.js': require.resolve('exceljs/dist/exceljs.min.js'),
  'maplibre/maplibre-gl.js': require.resolve('maplibre-gl/dist/maplibre-gl.js'),
  'maplibre/maplibre-gl.css': require.resolve('maplibre-gl/dist/maplibre-gl.css'),
  'maplibre-leaflet/leaflet-maplibre-gl.js': require.resolve('@maplibre/maplibre-gl-leaflet'),
};
for (const [file, source] of Object.entries(vendorFiles)) {
  const target = path.join(out, 'vendor', file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
}
fs.writeFileSync(path.join(out, '_headers'), [
  '/vendor/*', '  Cache-Control: public, max-age=2592000', '',
  '/*', '  X-Content-Type-Options: nosniff', '',
].join('\n'));

let count = 0;
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : count++));
walk(out);
console.log(`dist/: ${count} files`);
