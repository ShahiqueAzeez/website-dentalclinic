'use strict';
/**
 * Geocoding + directions. Google Geocoding/Directions APIs when
 * GOOGLE_MAPS_SERVER_KEY is set (keeps the key server-side); otherwise free
 * fallbacks so the demo never blocks: Open-Meteo geocoding and a straight
 * line route.
 */
const { fetchJson } = require('./http');
const { decodePolyline, haversineKm } = require('../services/geo');

function createGeoProvider(config) {
  const key = config.googleServerKey;
  const timeoutMs = config.feedTimeoutMs;

  async function geocode(query) {
    if (key) {
      const r = await fetchJson(`https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&key=${key}`, { timeoutMs });
      if (r.status !== 'OK' || !r.results.length) throw new Error(`Geocoding: ${r.status}${r.error_message ? ` (${r.error_message})` : ''}`);
      const g = r.results[0];
      const vp = g.geometry.viewport;
      return {
        provider: 'google', label: g.formatted_address, lat: g.geometry.location.lat, lng: g.geometry.location.lng,
        bounds: vp ? { north: vp.northeast.lat, east: vp.northeast.lng, south: vp.southwest.lat, west: vp.southwest.lng } : null,
      };
    }
    const r = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1`, { timeoutMs });
    const g = r.results && r.results[0];
    if (!g) throw new Error(`No match for "${query}"`);
    return { provider: 'open-meteo', label: [g.name, g.admin1, g.country].filter(Boolean).join(', '), lat: g.latitude, lng: g.longitude, bounds: null };
  }

  async function directions(origin, destination, mode = 'driving') {
    if (key) {
      const url = `https://maps.googleapis.com/maps/api/directions/json?origin=${origin.lat},${origin.lng}`
        + `&destination=${destination.lat},${destination.lng}&mode=${mode}&key=${key}`;
      const r = await fetchJson(url, { timeoutMs });
      if (r.status === 'OK' && r.routes.length) {
        const route = r.routes[0];
        const leg = route.legs[0];
        return {
          provider: 'google', distanceM: leg.distance.value, durationS: leg.duration.value,
          points: decodePolyline(route.overview_polyline.points),
          steps: leg.steps.map((s) => ({ instruction: s.html_instructions.replace(/<[^>]+>/g, ''), distanceM: s.distance.value })),
        };
      }
      console.warn(`[directions] ${r.status}; falling back to straight line`);
    }
    const distanceM = Math.round(haversineKm(origin, destination) * 1000);
    return { provider: 'straight-line', distanceM, durationS: null, points: [origin, destination], steps: [] };
  }

  return { geocode, directions };
}

module.exports = { createGeoProvider };
