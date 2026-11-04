'use strict';
/** Simulation progression drives the shared pipeline and tracking intervals. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeCtx, sleep, fakeFeeds } = require('./helpers');
const { destinationPoint } = require('../src/services/geo');

const tokyo = { lat: 35.6762, lng: 139.6503 };

test('earthquake progression escalates Normal -> Severe and updates tracking interval', async () => {
  const ctx = await makeCtx({ SIM_PEOPLE_COUNT: '4' });
  await ctx.simulation.start({ center: tokyo, label: 'Tokyo test', withSimulatedPeople: true });
  await sleep(250); // 40 "seconds" at SIM_TIME_SCALE 0.002 = 80 ms
  await ctx.simulation.stop();

  const severities = ctx.bus.events.filter((e) => e.event === 'tracking:interval').map((e) => e.payload);
  assert.deepEqual(severities.map((s) => s.severity), ['Normal', 'Mild', 'Moderate', 'High', 'Severe']);
  // simulation mode uses SIM_TRACKING_TIME_SCALE (default 12): 10 min -> 50 s, 2 min -> 10 s
  assert.equal(severities[0].intervalMs, 50000);
  assert.equal(severities[4].intervalMs, 10000);

  const alerts = ctx.bus.events.filter((e) => e.event === 'alert:new');
  assert.equal(alerts.length, 5);
  assert.match(alerts[4].payload.voice.ta, /நிலநடுக்க/);

  const d = await ctx.pipeline.activeDisaster();
  assert.equal(d.severity, 'Severe');
  assert.equal(d.magnitude, 6.8);
  const zones = ctx.runtime.zones;
  assert.equal(zones.filter((z) => z.type === 'danger').length, 1);
  assert.equal(zones.filter((z) => z.type === 'safe').length, 4);
  const sim = await ctx.store.people.find({ origin: 'simulated' });
  assert.equal(sim.length, 4);
  assert.ok(sim.every((p) => p.lastLocation && p.lastLocation.source === 'simulated'));
});

test('citizen inside the danger zone gets an EN/TA warning with nearest safe zone', async () => {
  const ctx = await makeCtx({ SIM_PEOPLE_COUNT: '0' });
  await ctx.auth.seedDemoUsers();
  const citizen = await ctx.store.users.findOne({ role: 'citizen' });
  await ctx.people.recordLocation(citizen.personId, { ...destinationPoint(tokyo, 10, 1), accuracyM: 10, source: 'gps' });
  await ctx.simulation.start({ center: tokyo, label: 'Tokyo', withSimulatedPeople: false });
  await sleep(150);
  await ctx.simulation.stop();
  const warn = ctx.bus.events.find((e) => e.event === 'zone:warning' && e.to === citizen._id);
  assert.ok(warn, 'zone:warning sent to the citizen');
  assert.equal(warn.payload.kind, 'inside_danger');
  assert.ok(warn.payload.nearestSafeZone);
  assert.ok(warn.payload.message.ta.length > 0);
  const person = await ctx.store.people.get(citizen.personId);
  assert.equal(person.markerStatus, 'in_danger');
});

test('live scan falls back to a simulated earthquake when no live event exists', async () => {
  const ctx = await makeCtx();
  ctx.runtime.mode = 'live';
  const out = await ctx.live.scan({ lat: tokyo.lat, lng: tokyo.lng, label: 'Japan' });
  await ctx.simulation.stop();
  assert.equal(out.usedFallback, true);
  const d = await ctx.pipeline.activeDisaster();
  assert.equal(d.source, 'simulated_fallback');
  assert.equal(await ctx.store.people.count({ origin: 'simulated' }), 0, 'live mode never spawns simulated people');
});

test('live scan uses a real quake when the feed returns one', async () => {
  const ctx = await makeCtx();
  ctx.feeds = fakeFeeds({ magnitude: 5.9, place: 'Off the coast of Honshu', lat: 36.1, lng: 140.9 });
  ctx.runtime.mode = 'live';
  const out = await ctx.live.scan({ lat: tokyo.lat, lng: tokyo.lng, label: 'Japan' });
  assert.equal(out.usedFallback, false);
  const d = await ctx.pipeline.activeDisaster();
  assert.equal(d.source, 'live');
  assert.equal(d.severity, 'High');
  assert.equal(ctx.pipeline.currentTracking().intervalMs, 2 * 60 * 1000, 'live mode uses real intervals');
});
