'use strict';
/** Feed adapters parse their documented response formats (network mocked). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFeeds } = require('../src/providers/feeds');
const { testConfig } = require('./helpers');

const RESPONSES = {
  'api.open-meteo.com/v1/forecast': { current: { temperature_2m: 21.4, relative_humidity_2m: 60, precipitation: 0.2, wind_speed_10m: 14, weather_code: 61 } },
  'api.open-meteo.com/v1/elevation': { elevation: [6] },
  'flood-api.open-meteo.com': { daily: { river_discharge: [120.5, 140.1, 180.3] } },
  'marine-api.open-meteo.com': { current: { wave_height: 1.8 } },
  'earthquake.usgs.gov': { features: [
    { properties: { mag: 4.1, place: '50 km E of Tokyo', time: 1700000000000 }, geometry: { coordinates: [140.2, 35.7, 30] } },
    { properties: { mag: 6.2, place: 'off the coast of Honshu', time: 1700000100000 }, geometry: { coordinates: [141.5, 36.4, 10] } },
    { properties: { mag: 7.0, place: 'Chile', time: 1700000200000 }, geometry: { coordinates: [-71, -33, 10] } },
  ] },
  'eonet.gsfc.nasa.gov': { events: [{ title: 'Wildfire X', categories: [{ id: 'wildfires' }] }, { title: 'Mount Y', categories: [{ id: 'volcanoes' }] }] },
  'sachet.ndma.gov.in': '<rss><channel><item><title><![CDATA[Heavy rain warning, Chennai]]></title></item></channel></rss>',
};

test('every adapter yields a reading; USGS picks the strongest nearby quake', async (t) => {
  const realFetch = global.fetch;
  t.after(() => { global.fetch = realFetch; });
  global.fetch = async (url) => {
    const key = Object.keys(RESPONSES).find((k) => String(url).includes(k));
    const body = RESPONSES[key];
    return { ok: !!key, status: key ? 200 : 404, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
  };
  const readings = await createFeeds(testConfig()).collect({ lat: 35.68, lng: 139.65 });
  const by = Object.fromEntries(readings.map((r) => [r.category, r]));
  for (const c of ['weather', 'geospatial', 'hydrological', 'oceanographic', 'seismic', 'satellite', 'geological', 'sachet']) {
    assert.equal(by[c].available, true, `${c}: ${by[c].summary}`);
  }
  assert.match(by.weather.summary, /21.4°C, rain/);
  assert.equal(by.seismic.data.strongest.magnitude, 6.2, 'Chile quake is outside the 500 km radius');
  assert.equal(by.seismic.data.count, 2);
  assert.match(by.sachet.summary, /Heavy rain warning/);
});

test('a failing source is reported unavailable instead of throwing', async (t) => {
  const realFetch = global.fetch;
  t.after(() => { global.fetch = realFetch; });
  global.fetch = async () => { throw new Error('offline'); };
  const readings = await createFeeds(testConfig()).collect({ lat: 0, lng: 0 });
  assert.equal(readings.length, 8);
  assert.ok(readings.every((r) => r.available === false && /offline/.test(r.summary)));
});
