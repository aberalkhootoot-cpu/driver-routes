'use strict';
/**
 * ترتيب أفضل مسار (مسار مفتوح: بيبدأ من نقطة البداية ومش لازم يرجع).
 * - المسافات: OSRM (طرق حقيقية، بالوقت) مع رجوع تلقائي للخط المستقيم.
 * - الخوارزمية: أقرب جار (Nearest Neighbour) + تحسين 2-opt و Or-opt.
 * - بيحترم قاعدة: الاستلام لازم قبل التسليم المرتبط بيه (depends_on).
 */

function haversineKm(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function straightMatrix(points) {
  return points.map((a) => points.map((b) => haversineKm(a, b)));
}

async function osrmMatrix(points, osrmUrl, fetchImpl = fetch) {
  const coords = points.map((p) => `${p.lng},${p.lat}`).join(';');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetchImpl(`${osrmUrl}/table/v1/driving/${coords}?annotations=duration`, {
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`OSRM ${res.status}`);
    const data = await res.json();
    if (data.code !== 'Ok' || !Array.isArray(data.durations)) throw new Error('OSRM bad response');
    // أي خانة null (مفيش طريق) نخليها كبيرة جدًا
    return data.durations.map((row) => row.map((v) => (v == null ? 1e9 : v)));
  } finally {
    clearTimeout(timer);
  }
}

async function buildMatrix(points, { routing = 'straight', osrmUrl, fetchImpl } = {}) {
  if (routing === 'osrm' && points.length > 1) {
    try {
      return { matrix: await osrmMatrix(points, osrmUrl, fetchImpl), source: 'osrm', unit: 'seconds' };
    } catch (e) {
      console.warn(`[optimize] OSRM failed (${e.message}), using straight-line distances`);
    }
  }
  return { matrix: straightMatrix(points), source: 'straight', unit: 'km' };
}

function pathCost(route, m) {
  let c = 0;
  for (let i = 1; i < route.length; i++) c += m[route[i - 1]][route[i]];
  return c;
}

function makeFeasible(before) {
  return (route) => {
    const pos = new Map(route.map((n, i) => [n, i]));
    for (const [node, must] of before) {
      if (pos.has(must) && pos.get(must) > pos.get(node)) return false;
    }
    return true;
  };
}

function nearestNeighbour(startNode, nodes, m, before) {
  const route = [startNode];
  const left = new Set(nodes.filter((n) => n !== startNode));
  while (left.size) {
    const cur = route[route.length - 1];
    let best = null;
    let bestD = Infinity;
    for (const n of left) {
      const must = before.get(n);
      if (must !== undefined && left.has(must)) continue; // الاستلام لسه ما حصلش
      if (m[cur][n] < bestD) { bestD = m[cur][n]; best = n; }
    }
    if (best === null) best = left.values().next().value; // احتياطي (حلقة اعتماد)
    route.push(best);
    left.delete(best);
  }
  return route;
}

function improve(route, m, feasible, fixedFirst) {
  const lo = fixedFirst ? 1 : 0;
  let cost = pathCost(route, m);
  let improved = true;
  let passes = 0;
  while (improved && passes++ < 50) {
    improved = false;
    // 2-opt: اعكس جزء من المسار
    for (let i = lo; i < route.length - 1; i++) {
      for (let k = i + 1; k < route.length; k++) {
        const cand = route.slice(0, i).concat(route.slice(i, k + 1).reverse(), route.slice(k + 1));
        const c = pathCost(cand, m);
        if (c + 1e-9 < cost && feasible(cand)) { route = cand; cost = c; improved = true; }
      }
    }
    // Or-opt: انقل جزء (1-3 نقط) لمكان تاني
    for (let len = 1; len <= 3; len++) {
      for (let i = lo; i + len <= route.length; i++) {
        const seg = route.slice(i, i + len);
        const rest = route.slice(0, i).concat(route.slice(i + len));
        for (let j = lo; j <= rest.length; j++) {
          if (j === i) continue;
          const cand = rest.slice(0, j).concat(seg, rest.slice(j));
          const c = pathCost(cand, m);
          if (c + 1e-9 < cost && feasible(cand)) { route = cand; cost = c; improved = true; break; }
        }
      }
    }
  }
  return { route, cost };
}

/**
 * stops: [{ id, lat, lng, depends_on? }]
 * start: { lat, lng } اختياري (مكان السواق أو المخزن)
 * يرجع { order: [stopId...], cost, unit, source }
 */
async function optimizeRoute(stops, start = null, opts = {}) {
  if (stops.length === 0) return { order: [], cost: 0, unit: 'km', source: 'none' };
  const points = start ? [start, ...stops] : [...stops];
  const offset = start ? 1 : 0;
  const { matrix: m, source, unit } = await buildMatrix(points, opts);

  const idToNode = new Map(stops.map((s, i) => [s.id, i + offset]));
  const before = new Map();
  for (const s of stops) {
    if (s.depends_on != null && idToNode.has(s.depends_on)) {
      before.set(idToNode.get(s.id), idToNode.get(s.depends_on));
    }
  }
  const feasible = makeFeasible(before);
  const stopNodes = stops.map((_, i) => i + offset);

  let best = null;
  if (start) {
    const nn = nearestNeighbour(0, [0, ...stopNodes], m, before);
    best = improve(nn, m, feasible, true);
  } else {
    // مفيش نقطة بداية: جرّب البداية من كل نقطة ممكنة وخد الأحسن
    let candidates = stopNodes.filter((n) => !before.has(n));
    if (candidates.length === 0) candidates = stopNodes;
    for (const s of candidates.slice(0, 30)) {
      const r = improve(nearestNeighbour(s, stopNodes, m, before), m, feasible, false);
      if (!best || r.cost < best.cost) best = r;
    }
  }
  const order = best.route.filter((n) => n >= offset).map((n) => stops[n - offset].id);
  return { order, cost: best.cost, unit, source };
}

module.exports = { optimizeRoute, haversineKm, pathCost };
