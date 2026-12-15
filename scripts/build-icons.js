'use strict';
// يولّد public/icons.js من أيقونات Lucide (مرة واحدة وقت التطوير): node scripts/build-icons.js
const fs = require('node:fs');
const path = require('node:path');

const NAMES = [
  'package', 'arrow-down', 'arrow-up', 'phone', 'message-circle', 'navigation', 'check', 'x', 'triangle-alert',
  'banknote', 'boxes', 'notebook-pen', 'map-pin', 'refresh-cw', 'languages', 'locate-fixed', 'chevron-left',
  'chevron-right', 'chevrons-left', 'chevrons-right', 'log-out', 'camera', 'phone-off', 'map-pin-off', 'user-x', 'clock', 'lock',
  'pencil', 'undo-2', 'trophy', 'circle-check', 'list', 'plus', 'route', 'clipboard-paste', 'trash-2', 'user',
  'users', 'map', 'wallet', 'truck', 'house', 'smartphone', 'key-round', 'calendar', 'search', 'circle-x', 'image',
  'party-popper', 'coffee', 'external-link', 'circle-alert', 'link', 'hash', 'settings', 'upload',
];
const dir = path.join(__dirname, '..', 'node_modules', 'lucide-static', 'icons');
const out = {};
for (const n of NAMES) {
  const svg = fs.readFileSync(path.join(dir, `${n}.svg`), 'utf8');
  out[n] = svg.slice(svg.indexOf('>', svg.indexOf('<svg')) + 1, svg.lastIndexOf('</svg>')).replace(/\s*\n\s*/g, '');
}
const js = `/* Generated from lucide-static (ISC license) by scripts/build-icons.js */
'use strict';
const ICONS = ${JSON.stringify(out, null, 0).replace(/","/g, '",\n"')};
function icon(name, cls = '') {
  return \`<svg class="ic \${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">\${ICONS[name] || ''}</svg>\`;
}
`;
fs.writeFileSync(path.join(__dirname, '..', 'public', 'icons.js'), js);
console.log(`icons.js: ${NAMES.length} icons`);
