'use strict';
/**
 * Geocoding + directions using free, keyless OpenStreetMap services:
 *  - geocode: Nominatim (fallback: Open-Meteo geocoding)
 *  - directions: OSRM (fallback: straight line)
 * Interface: { geocode(query), directions(origin, destination, mode) }.
 * The public servers have fair-use policies (Nominatim: max 1 request/s,
 * identifying User-Agent). Point NOMINATIM_URL / OSRM_URL at a self-hosted
 * instance for anything beyond a demo.
 */
const { fetchJson } = require('./http');
const { haversineKm } = require('../services/geo');

function createGeoProvider(config) {
  const timeoutMs = config.feedTimeoutMs;
  const headers = { 'User-Agent': config.geocoderUserAgent, 'Accept-Language': 'en' };
  const cache = new Map(); // query -> result (keeps us well inside Nominatim's rate limit)

  async function nominatim(query) {
    const r = await fetchJson(`${config.geocoderUrl}/search?q=${encodeURIComponent(query)}&format=jsonv2&limit=1`, { timeoutMs, headers });
    const g = Array.isArray(r) && r[0];
    if (!g) throw new Error(`No match for "${query}"`);
    const [south, north, west, east] = (g.boundingbox || []).map(Number);
    return {
      provider: 'nominatim', label: g.display_name, lat: Number(g.lat), lng: Number(g.lon),
      bounds: Number.isFinite(north) ? { north, south, east, west } : null,
    };
  }

  async function openMeteo(query) {
    const r = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1`, { timeoutMs });
    const g = r.results && r.results[0];
    if (!g) throw new Error(`No match for "${query}"`);
    return { provider: 'open-meteo', label: [g.name, g.admin1, g.country].filter(Boolean).join(', '), lat: g.latitude, lng: g.longitude, bounds: null };
  }

  async function geocode(query) {
    const q = String(query || '').trim();
    if (!q) throw Object.assign(new Error('query required'), { status: 400 });
    const key = q.toLowerCase();
    if (cache.has(key)) return cache.get(key);
    let result;
    try { result = await nominatim(q); } catch (err) {
      console.warn(`[geocode] Nominatim failed (${err.message}); trying Open-Meteo`);
      result = await openMeteo(q);
    }
    cache.set(key, result);
    return result;
  }

  async function directions(origin, destination, mode = 'driving') {
    const profile = mode === 'walking' ? 'foot' : 'driving';
    try {
      const url = `${config.routerUrl}/route/v1/${profile}/${origin.lng},${origin.lat};${destination.lng},${destination.lat}`
        + '?overview=full&geometries=geojson&steps=true';
      const r = await fetchJson(url, { timeoutMs, headers });
      if (r.code !== 'Ok' || !r.routes?.length) throw new Error(r.code || 'no route');
      const route = r.routes[0];
      return {
        provider: 'osrm',
        distanceM: Math.round(route.distance),
        durationS: Math.round(route.duration),
        points: route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng })),
        steps: (route.legs[0]?.steps || []).map((s) => ({
          instruction: [s.maneuver.type, s.maneuver.modifier, s.name ? `onto ${s.name}` : ''].filter(Boolean).join(' '),
          distanceM: Math.round(s.distance),
        })),
      };
    } catch (err) {
      console.warn(`[directions] OSRM unavailable (${err.message}); straight line`);
      const distanceM = Math.round(haversineKm(origin, destination) * 1000);
      return { provider: 'straight-line', distanceM, durationS: null, points: [origin, destination], steps: [] };
    }
  }

  return { geocode, directions };
}

module.exports = { createGeoProvider };
