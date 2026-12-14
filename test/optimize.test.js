'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { optimizeRoute } = require('../src/lib/optimize');

// نقط على خط واحد بترتيب ملخبط
const line = [
  { id: 1, lat: 30.0, lng: 31.40 },
  { id: 2, lat: 30.0, lng: 31.10 },
  { id: 3, lat: 30.0, lng: 31.30 },
  { id: 4, lat: 30.0, lng: 31.20 },
  { id: 5, lat: 30.0, lng: 31.50 },
];

test('orders stops along the line from the start point', async () => {
  const r = await optimizeRoute(line, { lat: 30.0, lng: 31.0 }, { routing: 'straight' });
  assert.deepEqual(r.order, [2, 4, 3, 1, 5]);
});

test('without a start point it picks the best end to start from', async () => {
  const r = await optimizeRoute(line, null, { routing: 'straight' });
  assert.ok(
    JSON.stringify(r.order) === JSON.stringify([2, 4, 3, 1, 5]) ||
      JSON.stringify(r.order) === JSON.stringify([5, 1, 3, 4, 2]),
  );
});

test('pickup always comes before its linked delivery', async () => {
  // التسليم (10) قريب من البداية، بس الاستلام بتاعه (11) بعيد
  const stops = [
    { id: 10, lat: 30.0, lng: 31.05, depends_on: 11 },
    { id: 11, lat: 30.0, lng: 31.50 },
    { id: 12, lat: 30.0, lng: 31.25 },
  ];
  const r = await optimizeRoute(stops, { lat: 30.0, lng: 31.0 }, { routing: 'straight' });
  assert.ok(r.order.indexOf(11) < r.order.indexOf(10), `got ${r.order}`);
});

test('falls back to straight-line when OSRM fails', async () => {
  const r = await optimizeRoute(line, { lat: 30, lng: 31 }, {
    routing: 'osrm', osrmUrl: 'http://x', fetchImpl: async () => { throw new Error('down'); },
  });
  assert.equal(r.source, 'straight');
  assert.equal(r.order.length, 5);
});

test('uses OSRM durations when available', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({
    code: 'Ok',
    // start, A, B : الطريق لـ A طويل جدًا رغم إنه قريب في الخط المستقيم
    durations: [[0, 1000, 10], [1000, 0, 10], [10, 10, 0]],
  }));
  const r = await optimizeRoute(
    [{ id: 'A', lat: 30, lng: 31.01 }, { id: 'B', lat: 30, lng: 31.2 }],
    { lat: 30, lng: 31 }, { routing: 'osrm', osrmUrl: 'http://x', fetchImpl },
  );
  assert.equal(r.source, 'osrm');
  assert.deepEqual(r.order, ['B', 'A']);
});

test('handles 60 random stops quickly', async () => {
  const stops = Array.from({ length: 60 }, (_, i) => ({ id: i, lat: 30 + Math.random() * 0.2, lng: 31 + Math.random() * 0.2 }));
  const t = Date.now();
  const r = await optimizeRoute(stops, { lat: 30.1, lng: 31.1 }, { routing: 'straight' });
  assert.equal(new Set(r.order).size, 60);
  assert.ok(Date.now() - t < 5000);
});

test('the fixed end changes stop order and is included in asymmetric driving time', async () => {
  const durations = [[0, 1, 2, 8], [1, 0, 1, 1], [2, 1, 0, 50], [8, 1, 50, 0]];
  const opts = { routing: 'osrm', osrmUrl: 'http://test', end: { lat: 24, lng: 55 },
    fetchImpl: async () => Response.json({ code: 'Ok', durations }) };
  const stops = [{ id: 1, lat: 25, lng: 55.1 }, { id: 2, lat: 25, lng: 55.2 }];
  const route = await optimizeRoute(stops, { lat: 25, lng: 55 }, opts);
  assert.deepEqual(route.order, [2, 1]);
  assert.equal(route.cost, 4);
});

test('a round trip includes the return leg and never adds a customer stop', async () => {
  const start = { lat: 25, lng: 55 };
  const stops = [{ id: 5, lat: 25, lng: 55.5 }];
  const open = await optimizeRoute(stops, start);
  const round = await optimizeRoute(stops, start, { end: start });
  assert.deepEqual(round.order, [5]);
  assert.ok(Math.abs(round.cost - 2 * open.cost) < 1e-7);
  const empty = await optimizeRoute([], start, { end: stops[0] });
  assert.deepEqual(empty.order, []);
  assert.ok(Math.abs(empty.cost - open.cost) < 1e-7);
});
