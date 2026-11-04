'use strict';
/**
 * Affected-region identification. The danger zone is a GeoJSON circle around
 * the epicenter sized by magnitude. Safe zones: ASSUMPTION, no shelter
 * registry was provided, so four shelters are generated just outside the
 * danger zone (NE/SE/SW/NW). Swap `safeZoneProvider` for a real shelter list.
 */
const { circlePolygon, destinationPoint } = require('./geo');

function defaultSafeZoneProvider(disaster) {
  const offset = disaster.affectedRadiusKm + Math.max(3, disaster.affectedRadiusKm * 0.2);
  return [45, 135, 225, 315].map((bearing, i) => ({
    name: `Safe Zone ${'ABCD'[i]}`,
    center: destinationPoint(disaster.epicenter, bearing, offset),
    radiusKm: 1.5,
  }));
}

function buildZones(disaster, { safeZoneProvider = defaultSafeZoneProvider } = {}) {
  const danger = {
    disasterId: disaster._id,
    type: 'danger',
    name: `${disaster.label} affected area`,
    geometry: circlePolygon(disaster.epicenter, disaster.affectedRadiusKm),
    center: disaster.epicenter,
    radiusKm: disaster.affectedRadiusKm,
    severity: disaster.severity,
  };
  const safe = safeZoneProvider(disaster).map((s) => ({
    disasterId: disaster._id,
    type: 'safe',
    name: s.name,
    geometry: circlePolygon(s.center, s.radiusKm, 24),
    center: s.center,
    radiusKm: s.radiusKm,
    severity: null,
  }));
  return [danger, ...safe];
}

module.exports = { buildZones, defaultSafeZoneProvider };
