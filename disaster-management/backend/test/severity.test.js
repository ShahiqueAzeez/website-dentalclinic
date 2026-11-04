'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  severityForMagnitude, intervalMsForSeverity, PROGRESSION, compareSeverity, affectedRadiusKm,
} = require('../src/services/severity');

const MIN = 60 * 1000;

test('severity -> tracking interval matches requirement 5', () => {
  assert.equal(intervalMsForSeverity('Severe'), 2 * MIN);
  assert.equal(intervalMsForSeverity('High'), 2 * MIN);
  assert.equal(intervalMsForSeverity('Mild'), 5 * MIN);
  assert.equal(intervalMsForSeverity('Normal'), 10 * MIN);
});

test('Moderate (unspecified in brief) uses the 5-minute assumption', () => {
  assert.equal(intervalMsForSeverity('Moderate'), 5 * MIN);
});

test('time scale compresses intervals for simulation demos', () => {
  assert.equal(intervalMsForSeverity('High', 12), 10 * 1000);
  assert.equal(intervalMsForSeverity('Normal', 12), 50 * 1000);
  assert.throws(() => intervalMsForSeverity('High', 0));
  assert.throws(() => intervalMsForSeverity('Catastrophic'));
});

test('simulated earthquake progression maps to the stated severities', () => {
  assert.deepEqual(
    PROGRESSION.map((s) => [s.atSeconds, s.magnitude, severityForMagnitude(s.magnitude)]),
    [[0, 2.0, 'Normal'], [10, 3.5, 'Mild'], [20, 4.5, 'Moderate'], [30, 5.8, 'High'], [40, 6.8, 'Severe']],
  );
  for (const s of PROGRESSION) assert.equal(severityForMagnitude(s.magnitude), s.level);
});

test('band edges and helpers', () => {
  assert.equal(severityForMagnitude(2.99), 'Normal');
  assert.equal(severityForMagnitude(3.0), 'Mild');
  assert.equal(severityForMagnitude(6.5), 'Severe');
  assert.ok(compareSeverity('Severe', 'Mild') > 0);
  assert.ok(affectedRadiusKm(6.8) > affectedRadiusKm(4.5));
  assert.equal(affectedRadiusKm(2), 2);
});
