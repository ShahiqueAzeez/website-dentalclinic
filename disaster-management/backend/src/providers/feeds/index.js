'use strict';
/**
 * Disaster data ingestion (requirement 1). Each adapter implements
 *   { category, provider, fetch({lat,lng}, ctx) -> { summary, data } }
 * and throws when the source is unavailable. collect() runs all adapters in
 * parallel with a timeout and never rejects: an unavailable source becomes
 * { available:false } and the pipeline falls back to simulated events.
 */
const { fetchJson } = require('../http');
const { haversineKm } = require('../../services/geo');

const WMO = { 0: 'clear', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 51: 'drizzle', 61: 'rain', 63: 'moderate rain', 65: 'heavy rain', 80: 'showers', 82: 'violent showers', 95: 'thunderstorm', 99: 'thunderstorm with hail' };

const adapters = [
  {
    category: 'weather', provider: 'Open-Meteo forecast',
    async fetch(p, { timeoutMs }) {
      const r = await fetchJson(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lng}&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,weather_code`, { timeoutMs });
      const c = r.current;
      return { summary: `${c.temperature_2m}°C, ${WMO[c.weather_code] || `code ${c.weather_code}`}, wind ${c.wind_speed_10m} km/h, rain ${c.precipitation} mm`, data: c };
    },
  },
  {
    category: 'geospatial', provider: 'Open-Meteo elevation',
    async fetch(p, { timeoutMs }) {
      const r = await fetchJson(`https://api.open-meteo.com/v1/elevation?latitude=${p.lat}&longitude=${p.lng}`, { timeoutMs });
      const m = r.elevation?.[0];
      return { summary: `Elevation ${m} m${m < 10 ? ' (low-lying: flood/tsunami exposure)' : ''}`, data: { elevationM: m } };
    },
  },
  {
    category: 'hydrological', provider: 'Open-Meteo flood (GloFAS)',
    async fetch(p, { timeoutMs }) {
      const r = await fetchJson(`https://flood-api.open-meteo.com/v1/flood?latitude=${p.lat}&longitude=${p.lng}&daily=river_discharge&forecast_days=3`, { timeoutMs });
      const q = (r.daily?.river_discharge || []).filter((v) => v != null);
      if (!q.length) throw new Error('no river at this point');
      return { summary: `River discharge ${q[0]} → ${q[q.length - 1]} m³/s (3-day)`, data: { dischargeM3s: q } };
    },
  },
  {
    category: 'oceanographic', provider: 'Open-Meteo marine',
    async fetch(p, { timeoutMs }) {
      const r = await fetchJson(`https://marine-api.open-meteo.com/v1/marine?latitude=${p.lat}&longitude=${p.lng}&current=wave_height`, { timeoutMs });
      const h = r.current?.wave_height;
      if (h == null) throw new Error('inland point: no marine data');
      return { summary: `Wave height ${h} m`, data: { waveHeightM: h } };
    },
  },
  {
    category: 'seismic', provider: 'USGS (M2.5+, past day)',
    async fetch(p, { timeoutMs, radiusKm }) {
      const r = await fetchJson('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson', { timeoutMs });
      const near = r.features.map((f) => ({
        magnitude: f.properties.mag, place: f.properties.place, time: new Date(f.properties.time).toISOString(),
        lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], depthKm: f.geometry.coordinates[2],
      })).filter((q) => q.magnitude != null && haversineKm(p, q) <= radiusKm)
        .sort((a, b) => b.magnitude - a.magnitude);
      return {
        summary: near.length ? `${near.length} quake(s) within ${radiusKm} km; strongest M${near[0].magnitude} ${near[0].place}` : `No M2.5+ quake within ${radiusKm} km in 24 h`,
        data: { strongest: near[0] || null, count: near.length },
      };
    },
  },
  {
    category: 'satellite', provider: 'NASA EONET',
    async fetch(p, { timeoutMs }) {
      const d = 5; // degrees
      const r = await fetchJson(`https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=30&bbox=${p.lng - d},${p.lat + d},${p.lng + d},${p.lat - d}`, { timeoutMs });
      const events = r.events.map((e) => ({ title: e.title, category: e.categories?.[0]?.id }));
      const sat = events.filter((e) => ['wildfires', 'severeStorms', 'floods', 'seaLakeIce', 'dustHaze'].includes(e.category));
      const geo = events.filter((e) => ['volcanoes', 'landslides', 'earthquakes'].includes(e.category));
      return { summary: `${sat.length} satellite-observed event(s) nearby`, data: { events: sat.slice(0, 10), geological: geo.slice(0, 10) } };
    },
  },
  {
    category: 'geological', provider: 'NASA EONET (volcanoes/landslides)',
    async fetch(p, { timeoutMs }) {
      const d = 5;
      const r = await fetchJson(`https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=60&category=volcanoes,landslides&bbox=${p.lng - d},${p.lat + d},${p.lng + d},${p.lat - d}`, { timeoutMs });
      const ev = r.events.map((e) => e.title);
      return { summary: ev.length ? ev.slice(0, 3).join('; ') : 'No open volcano/landslide events nearby', data: { events: ev } };
    },
  },
  {
    category: 'sachet', provider: 'NDMA SACHET CAP feed',
    async fetch(p, { timeoutMs }) {
      const xml = await fetchJson('https://sachet.ndma.gov.in/cap_public_website/rss/rss_india.xml', { timeoutMs, raw: true });
      const titles = [...xml.matchAll(/<item>[\s\S]*?<title>([\s\S]*?)<\/title>/g)].map((m) => m[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim());
      return { summary: titles.length ? `${titles.length} active CAP alert(s); latest: ${titles[0]}` : 'No active CAP alerts', data: { titles: titles.slice(0, 10) } };
    },
  },
];

function createFeeds(config, list = adapters) {
  return {
    adapters: list,
    async collect(point) {
      return Promise.all(list.map(async (a) => {
        try {
          const r = await a.fetch(point, { timeoutMs: config.feedTimeoutMs, radiusKm: config.liveQuakeSearchRadiusKm });
          return { category: a.category, provider: a.provider, available: true, summary: r.summary, data: r.data };
        } catch (err) {
          return { category: a.category, provider: a.provider, available: false, summary: `Unavailable: ${err.message}`, data: null };
        }
      }));
    },
  };
}

module.exports = { createFeeds, adapters };
