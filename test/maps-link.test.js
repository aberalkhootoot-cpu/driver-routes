'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractCoords, resolveMapsLink } = require('../src/lib/maps-link');

test('extracts the pin (!3d!4d) in preference to the @ viewport', () => {
  const url = 'https://www.google.com/maps/place/X/@30.1,31.1,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d30.0444196!4d31.2357116';
  assert.deepEqual(extractCoords(url), { lat: 30.0444196, lng: 31.2357116 });
});

test('extracts q= / destination= / @ / plain', () => {
  assert.deepEqual(extractCoords('https://maps.google.com/?q=30.05,31.24'), { lat: 30.05, lng: 31.24 });
  assert.deepEqual(extractCoords('https://www.google.com/maps/dir/?api=1&destination=29.97%2C31.13'), { lat: 29.97, lng: 31.13 });
  assert.deepEqual(extractCoords('https://www.google.com/maps/@30.0,31.2,15z'), { lat: 30, lng: 31.2 });
  assert.deepEqual(extractCoords(' 30.0444, 31.2357 '), { lat: 30.0444, lng: 31.2357 });
  assert.deepEqual(extractCoords('https://www.google.com/maps/search/30.0444,+31.2357'), { lat: 30.0444, lng: 31.2357 });
  assert.equal(extractCoords('https://www.google.com/maps/place/Cairo+Tower'), null);
});

test('follows short-link redirects', async () => {
  const fakeFetch = async (url) => {
    if (url === 'https://maps.app.goo.gl/abc') {
      return new Response(null, { status: 302, headers: { location: 'https://www.google.com/maps/place/Shop/@30.2,31.3,17z/data=!3d30.21!4d31.31' } });
    }
    throw new Error('unexpected ' + url);
  };
  const r = await resolveMapsLink('https://maps.app.goo.gl/abc', { fetchImpl: fakeFetch });
  assert.equal(r.lat, 30.21);
  assert.equal(r.lng, 31.31);
});

test('reads coordinates from final page body when URL has none', async () => {
  const fakeFetch = async () => new Response('<html>... "center=30.5%2C31.5" ...!3d30.55!4d31.56 ...</html>', { status: 200 });
  const r = await resolveMapsLink('https://maps.app.goo.gl/xyz', { fetchImpl: fakeFetch });
  assert.deepEqual([r.lat, r.lng], [30.55, 31.56]);
});

test('clear Arabic error when nothing found', async () => {
  await assert.rejects(resolveMapsLink('hello'), /الإحداثيات/);
});

test('extracts only the shared map link from a delivery message before resolving redirects', async () => {
  const short = 'https://maps.app.goo.gl/example';
  const pin = 'https://www.google.com/maps?q=25.2,55.3';
  const fetchImpl = async (url) => {
    assert.equal(url, short);
    return new Response(null, { status: 302, headers: { location: pin } });
  };
  const message = `Delivery S-123 cash 320 +971 50 000 0000 (${short}). ملاحظات`;
  assert.deepEqual(await resolveMapsLink(message, { fetchImpl }), { lat: 25.2, lng: 55.3, resolved_url: pin });
  assert.deepEqual(await resolveMapsLink('Location: ' + pin + ' Thank you'), { lat: 25.2, lng: 55.3, resolved_url: pin });
});
