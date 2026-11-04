'use strict';
/**
 * Severity rules. The table lives in shared/severity.json so the backend and
 * clients agree; this module is the only code that interprets it.
 */
const table = require('../../../shared/severity.json');

const LEVELS = table.levels.map((l) => l.level);
const byLevel = Object.fromEntries(table.levels.map((l) => [l.level, l]));

function assertLevel(level) {
  if (!byLevel[level]) throw new Error(`Unknown severity level: ${level}`);
}

/** Magnitude to severity level (fictional demo bands). */
function severityForMagnitude(magnitude) {
  if (typeof magnitude !== 'number' || Number.isNaN(magnitude)) throw new Error('magnitude must be a number');
  let result = LEVELS[0];
  for (const l of table.levels) if (magnitude >= l.minMagnitude) result = l.level;
  return result;
}

/**
 * Citizen GPS sampling interval for a severity (requirement 5):
 * High/Severe 2 min, Mild 5 min, Normal 10 min, Moderate 5 min (assumption).
 * timeScale > 1 compresses the interval for demos (12 means 2 min becomes 10 s).
 */
function intervalMsForSeverity(level, timeScale = 1) {
  assertLevel(level);
  if (!(timeScale > 0)) throw new Error('timeScale must be > 0');
  return Math.round((byLevel[level].trackingIntervalMinutes * 60 * 1000) / timeScale);
}

function compareSeverity(a, b) {
  return LEVELS.indexOf(a) - LEVELS.indexOf(b);
}

function tamilLevel(level) { assertLevel(level); return byLevel[level].ta; }

/** Fictional affected radius: grows roughly 3x per magnitude unit; minimum 2 km. */
function affectedRadiusKm(magnitude) {
  return Math.max(2, Math.round(10 ** (0.5 * magnitude - 1.8) * 10) / 10);
}

module.exports = {
  LEVELS,
  PROGRESSION: table.earthquakeProgression,
  severityForMagnitude,
  intervalMsForSeverity,
  compareSeverity,
  tamilLevel,
  affectedRadiusKm,
};
