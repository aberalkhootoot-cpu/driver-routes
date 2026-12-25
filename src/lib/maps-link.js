'use strict';
/**
 * استخراج الإحداثيات (lat, lng) من لينكات جوجل ماب بكل أشكالها:
 *  - https://www.google.com/maps/place/.../@30.04,31.23,17z/data=...!3d30.0444!4d31.2357
 *  - https://maps.google.com/?q=30.0444,31.2357
 *  - https://www.google.com/maps/dir/?api=1&destination=30.0444,31.2357
 *  - https://maps.app.goo.gl/xxxx  (لينك مختصر: بنتابع التحويل)
 *  - أو إحداثيات مكتوبة مباشرة "30.0444, 31.2357"
 */

const NUM = '(-?\\d{1,3}(?:\\.\\d+)?)';

function valid(lat, lng) {
  return (
    Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

function pick(m) {
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return valid(lat, lng) ? { lat, lng } : null;
}

/** يحاول يطلع الإحداثيات من نص (لينك أو صفحة) بدون أي اتصال بالنت */
function extractCoords(text) {
  if (!text || typeof text !== 'string') return null;
  let s = text;
  try { s = decodeURIComponent(text); } catch { /* keep raw */ }
  // "٢٥٫٢٦٧٦، ٥٥٫٢٩٦٢" typed on an Arabic keyboard
  s = s.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15)).replace(/٫/g, '.').replace(/،/g, ',');

  // 1) مكان الدبوس الفعلي (أدق من مركز الشاشة)
  const pin = pick(s.match(new RegExp(`!3d${NUM}!4d${NUM}`)));
  if (pin) return pin;

  // 2) باراميترات صريحة
  const param = pick(
    s.match(new RegExp(`[?&](?:q|query|destination|daddr|ll|sll|center|saddr)=(?:loc:)?${NUM}\\s*,\\s*${NUM}`))
  );
  if (param) return param;

  // 3) مركز الخريطة @lat,lng
  const at = pick(s.match(new RegExp(`@${NUM},${NUM}`)));
  if (at) return at;

  // 4) إحداثيات مكتوبة لوحدها
  const plain = pick(s.trim().match(new RegExp(`^${NUM}\\s*,\\s*${NUM}$`)));
  if (plain) return plain;

  // 5) /maps/search/30.04,+31.23 أو /maps/place/30.04,31.23
  const pathCoords = pick(s.match(new RegExp(`/(?:search|place)/${NUM}\\s*,\\s*\\+?${NUM}`)));
  if (pathCoords) return pathCoords;

  return null;
}

/** اسم المكان أو العنوان المكتوب في اللينك (لو مفيش إحداثيات) */
function extractPlaceQuery(url) {
  let s = url;
  try { s = decodeURIComponent(url.replace(/\+/g, ' ')); } catch { /* keep raw */ }
  const q = s.match(/[?&](?:q|query|destination|daddr)=([^&]+)/);
  if (q) return q[1].trim();
  const place = s.match(/\/maps\/(?:place|search)\/([^/@?]+)/);
  if (place) return place[1].trim();
  return null;
}

const SHORT_HOSTS = /^(maps\.app\.goo\.gl|goo\.gl|g\.co|maps\.google\.[a-z.]+|www\.google\.[a-z.]+|google\.[a-z.]+)$/i;

// A shared message can include the order number, phone and cash alongside the link.
function mapInput(value) {
  const text = String(value ?? '').trim();
  const links = text.match(/https?:\/\/[^\s<>"'\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gi) || [];
  for (const raw of links) {
    let candidate = raw.replace(/[.,،؛;!?؟\]}>]+$/u, '');
    if (candidate.endsWith(')') && !candidate.includes('(')) candidate = candidate.slice(0, -1);
    let link;
    try { link = new URL(candidate); } catch { continue; }
    if (!SHORT_HOSTS.test(link.hostname)) continue;
    if (/^(?:maps\.|g\.co$|goo\.gl$)/i.test(link.hostname) || /^\/maps(?:\/|$)/.test(link.pathname)) return candidate;
  }
  return text;
}

/** يتابع التحويلات للينكات المختصرة ويرجع كل اللينكات اللي عدى عليها */
async function followRedirects(url, fetchImpl = fetch, maxHops = 6) {
  const chain = [url];
  let current = url;
  for (let i = 0; i < maxHops; i++) {
    if (i > 0 && extractCoords(current)) return { chain, body: '' }; // لقينا الإحداثيات، مش محتاجين نكمل
    const res = await fetchImpl(current, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; route-app)' },
    });
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      current = new URL(loc, current).toString();
      chain.push(current);
      continue;
    }
    // صفحة نهائية: ممكن الإحداثيات تكون جوه الـ HTML
    let body = '';
    try { body = await res.text(); } catch { /* ignore */ }
    return { chain, body };
  }
  return { chain, body: '' };
}

async function geocode(query, apiKey, fetchImpl = fetch) {
  const u = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&key=${apiKey}&language=ar`;
  const res = await fetchImpl(u);
  const data = await res.json();
  const loc = data?.results?.[0]?.geometry?.location;
  return loc && valid(loc.lat, loc.lng) ? { lat: loc.lat, lng: loc.lng } : null;
}

/**
 * يحول لينك جوجل ماب لإحداثيات.
 * يرجع { lat, lng, resolved_url } أو يرمي Error برسالة عربي واضحة.
 */
async function resolveMapsLink(input, { fetchImpl = fetch, googleApiKey = '' } = {}) {
  const url = mapInput(input);
  if (!url) throw new Error('لينك الخريطة فاضي');

  const direct = extractCoords(url);
  if (direct) return { ...direct, resolved_url: url };

  let host = '';
  try { host = new URL(url).hostname; } catch { /* not a url */ }

  let lastUrl = url;
  if (host && SHORT_HOSTS.test(host)) {
    let result;
    try {
      result = await followRedirects(url, fetchImpl);
    } catch {
      throw new Error('مش قادر أفتح اللينك، اتأكد إنه شغال أو اكتب الإحداثيات');
    }
    for (const u of result.chain) {
      const c = extractCoords(u);
      if (c) return { ...c, resolved_url: u };
    }
    lastUrl = result.chain[result.chain.length - 1];
    const fromBody = extractCoords(result.body);
    if (fromBody) return { ...fromBody, resolved_url: lastUrl };
  }

  const query = extractPlaceQuery(lastUrl);
  if (query && googleApiKey) {
    const g = await geocode(query, googleApiKey, fetchImpl).catch(() => null);
    if (g) return { ...g, resolved_url: lastUrl };
  }
  throw new Error('مش لاقي الإحداثيات في اللينك. افتح المكان في جوجل ماب واعمل مشاركة (Share) وابعت اللينك، أو اكتب الإحداثيات');
}

module.exports = { mapInput, extractCoords, extractPlaceQuery, resolveMapsLink };
