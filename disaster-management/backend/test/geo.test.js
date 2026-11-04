'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const geo = require('../src/services/geo');
const { computeMarkerStatus } = require('../src/services/markerStatus');

const tokyo = { lat: 35.6762, lng: 139.6503 };

test('circle polygon contains its centre and excludes far points', () => {
  const poly = geo.circlePolygon(tokyo, 10);
  assert.ok(geo.pointInPolygon(tokyo, poly));
  const outside = geo.destinationPoint(tokyo, 90, 15);
  assert.ok(!geo.pointInPolygon(outside, poly));
  const d = geo.distanceToPolygonKm(outside, poly);
  assert.ok(d > 4.5 && d < 5.5, `expected ~5 km, got ${d}`);
});

test('haversine and polyline decoding', () => {
  assert.ok(Math.abs(geo.haversineKm(tokyo, geo.destinationPoint(tokyo, 0, 3)) - 3) < 0.01);
  assert.deepEqual(geo.decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@'), [
    { lat: 38.5, lng: -120.2 }, { lat: 40.7, lng: -120.95 }, { lat: 43.252, lng: -126.453 },
  ]);
});

test('marker colour precedence (requirement 7)', () => {
  const fresh = { lat: 1, lng: 1, accuracyM: 5, source: 'gps', timestamp: new Date().toISOString() };
  const old = { ...fresh, timestamp: new Date(Date.now() - 3600e3).toISOString() };
  const base = { kind: 'citizen', selfStatus: 'unknown', verified: false, zoneState: 'clear', lastLocation: fresh };
  const m = (p, open = false) => computeMarkerStatus({ ...base, ...p }, { hasOpenRequest: open, staleAfterMs: 60e3 }).markerStatus;
  assert.equal(m({ kind: 'rescue_team' }), 'rescue_team');
  assert.equal(m({ kind: 'rescue_team', lastLocation: old }), 'unavailable');
  assert.equal(m({ selfStatus: 'sos', lastLocation: old }), 'rescue_required');
  assert.equal(m({}, true), 'rescue_required');
  assert.equal(m({ lastLocation: null }), 'unavailable');
  assert.equal(m({ lastLocation: old }), 'unavailable');
  assert.equal(m({ zoneState: 'inside_danger' }), 'in_danger');
  assert.equal(m({ zoneState: 'approaching_danger' }), 'in_danger');
  assert.equal(m({ selfStatus: 'safe', zoneState: 'inside_danger' }), 'in_danger');
  assert.equal(m({ selfStatus: 'rescued', zoneState: 'inside_danger' }), 'safe');
  assert.equal(m({}), 'safe');
});
