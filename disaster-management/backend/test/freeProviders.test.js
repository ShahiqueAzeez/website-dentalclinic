'use strict';
/** Free providers: Nominatim geocoding, OSRM routing, Exotel calls (network mocked). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGeoProvider } = require('../src/providers/geo');
const { createCalls } = require('../src/providers/calls');
const { testConfig } = require('./helpers');

function mockFetch(t, handler) {
  const real = global.fetch;
  const calls = [];
  global.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const { status = 200, body } = await handler(String(url), init);
    return { ok: status < 400, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
  };
  t.after(() => { global.fetch = real; });
  return calls;
}

test('Nominatim geocoding returns label, point and bounds with an identifying User-Agent', async (t) => {
  const calls = mockFetch(t, () => ({ body: [{ lat: '36.57', lon: '139.24', display_name: 'Japan', boundingbox: ['20.2', '45.7', '122.7', '154.2'] }] }));
  const geo = createGeoProvider(testConfig());
  const r = await geo.geocode('Japan');
  assert.deepEqual(r, { provider: 'nominatim', label: 'Japan', lat: 36.57, lng: 139.24, bounds: { north: 45.7, south: 20.2, east: 154.2, west: 122.7 } });
  assert.match(calls[0].url, /nominatim\.openstreetmap\.org\/search\?q=Japan/);
  assert.equal(calls[0].init.headers['User-Agent'], 'dms-hackathon-poc/0.1');
  await geo.geocode('japan');
  assert.equal(calls.length, 1, 'repeat queries are cached');
});

test('geocoding falls back to Open-Meteo when Nominatim fails', async (t) => {
  mockFetch(t, (url) => (url.includes('nominatim')
    ? { status: 503, body: 'busy' }
    : { body: { results: [{ name: 'Chennai', admin1: 'Tamil Nadu', country: 'India', latitude: 13.08, longitude: 80.27 }] } }));
  const r = await createGeoProvider(testConfig()).geocode('Chennai');
  assert.equal(r.provider, 'open-meteo');
  assert.equal(r.label, 'Chennai, Tamil Nadu, India');
});

test('OSRM directions return the route geometry, distance, duration and steps', async (t) => {
  const calls = mockFetch(t, () => ({ body: {
    code: 'Ok',
    routes: [{ distance: 1234.4, duration: 180.6, geometry: { coordinates: [[80.27, 13.08], [80.28, 13.09]] },
      legs: [{ steps: [{ maneuver: { type: 'turn', modifier: 'left' }, name: 'Beach Rd', distance: 300 }] }] }],
  } }));
  const r = await createGeoProvider(testConfig()).directions({ lat: 13.08, lng: 80.27 }, { lat: 13.09, lng: 80.28 });
  assert.equal(r.provider, 'osrm');
  assert.equal(r.distanceM, 1234);
  assert.equal(r.durationS, 181);
  assert.deepEqual(r.points, [{ lat: 13.08, lng: 80.27 }, { lat: 13.09, lng: 80.28 }]);
  assert.equal(r.steps[0].instruction, 'turn left onto Beach Rd');
  assert.match(calls[0].url, /\/route\/v1\/driving\/80\.27,13\.08;80\.28,13\.09\?overview=full&geometries=geojson/);
});

test('directions fall back to a straight line when OSRM has no route', async (t) => {
  mockFetch(t, () => ({ body: { code: 'NoRoute', routes: [] } }));
  const r = await createGeoProvider(testConfig()).directions({ lat: 0, lng: 0 }, { lat: 0, lng: 0.01 });
  assert.equal(r.provider, 'straight-line');
  assert.ok(r.distanceM > 1000 && r.distanceM < 1200);
});

test('Exotel is the default provider and connects each number to the flow', async (t) => {
  const calls = mockFetch(t, () => ({ body: { Call: { Sid: 'abc123' } } }));
  const provider = createCalls(testConfig({
    EXOTEL_SID: 'acme', EXOTEL_API_KEY: 'key', EXOTEL_API_TOKEN: 'tok', EXOTEL_CALLER_ID: '04412345678',
    EXOTEL_FLOW_URL: 'http://my.exotel.com/acme/exoml/start_voice/42',
  }));
  assert.equal(provider.name, 'exotel');
  const r = await provider.call('+911111111111', { en: 'x', ta: 'y' }, { customField: 'Japan M6.8 Severe' });
  assert.equal(r.ref, 'abc123');
  assert.equal(calls[0].url, 'https://api.exotel.com/v1/Accounts/acme/Calls/connect.json');
  assert.equal(calls[0].init.headers.Authorization, `Basic ${Buffer.from('key:tok').toString('base64')}`);
  const form = new URLSearchParams(calls[0].init.body);
  assert.equal(form.get('From'), '+911111111111');
  assert.equal(form.get('CallerId'), '04412345678');
  assert.equal(form.get('Url'), 'http://my.exotel.com/acme/exoml/start_voice/42');
  assert.equal(form.get('CustomField'), 'Japan M6.8 Severe');
});

test('without Exotel credentials calls fall back to the log provider', () => {
  assert.equal(createCalls(testConfig()).name, 'log');
});
