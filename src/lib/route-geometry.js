'use strict';

function routeMapPath(stops, start, end) {
  const pending = stops.filter(stop => stop.status === 'pending');
  const latest = !pending.length && end
    ? stops.reduce((last, stop) => stop.completed_at && (!last || stop.completed_at > last.completed_at) ? stop : last, null)
    : null;
  const path = [latest || start, ...pending, end].filter(Boolean).map(({ lat, lng }) => ({ lat, lng }));
  return path.filter((point, i) => !i || point.lat !== path[i - 1].lat || point.lng !== path[i - 1].lng);
}

async function geoapifyLines(waypoints, apiKey, fetchImpl) {
  const url = new URL('https://api.geoapify.com/v1/routing');
  url.search = new URLSearchParams({ waypoints, mode: 'drive', apiKey });
  const response = await fetchImpl(url.href, { signal: AbortSignal.timeout(7000), redirect: 'error' });
  if (!response.ok) return null;

  const geometry = (await response.json()).features?.[0]?.geometry;
  const lines = geometry?.type === 'LineString' ? [geometry.coordinates] : geometry?.coordinates;
  if (!['LineString', 'MultiLineString'].includes(geometry?.type) || !Array.isArray(lines) ||
      !lines.length || !lines.every(line => Array.isArray(line) && line.length >= 2 &&
        line.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Math.abs(p[0]) <= 180 &&
          Number.isFinite(p[1]) && Math.abs(p[1]) <= 90))) return null;

  return lines.map(line => line.map(([lng, lat]) => [lat, lng]));
}

function createRoadGeometryLookup(apiKey, fetchImpl) {
  const cache = new Map();
  return async (path) => {
    const waypoints = path.map(p => `${p.lat},${p.lng}`).join('|');
    if (!apiKey || path.length < 2) return { waypoints, lines: null };

    const cached = cache.get(waypoints);
    if (cached && cached.expires > Date.now()) return { waypoints, lines: cached.lines };

    const lines = await geoapifyLines(waypoints, apiKey, fetchImpl).catch(() => null);
    if (cache.size >= 64) cache.delete(cache.keys().next().value);
    cache.set(waypoints, { lines, expires: Date.now() + (lines ? 300000 : 60000) });
    return { waypoints, lines };
  };
}

module.exports = { routeMapPath, createRoadGeometryLookup };
