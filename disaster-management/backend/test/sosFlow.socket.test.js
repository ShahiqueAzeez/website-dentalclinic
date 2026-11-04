'use strict';
/**
 * End-to-end over real HTTP + Socket.IO, three clients like the three phones:
 * citizen moves -> dashboard & rescue see it; citizen SOS -> rescue accepts
 * -> rescued -> dashboard sees the person turn green.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { io: connect } = require('socket.io-client');
const EVENTS = require('../../shared/events.json');
const { createServer } = require('../src/app');
const { createMemoryStore } = require('../src/store/memoryStore');
const { createLogPush } = require('../src/providers/push');
const { createLogCalls } = require('../src/providers/calls');
const { createGeoProvider } = require('../src/providers/geo');
const { testConfig, fakeFeeds } = require('./helpers');

const E = EVENTS.serverToClient;
const C = EVENTS.clientToServer;

function waitFor(socket, event, pred = () => true, ms = 3000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { socket.off(event, h); reject(new Error(`timeout waiting for ${event}`)); }, ms);
    function h(payload) { if (pred(payload)) { clearTimeout(t); socket.off(event, h); resolve(payload); } }
    socket.on(event, h);
  });
}
const emit = (socket, event, payload) => new Promise((resolve) => socket.emit(event, payload, resolve));

test('three-phone flow over Socket.IO', async (t) => {
  const config = testConfig({ EXOTEL_WEBHOOK_TOKEN: 'hook-secret' });
  // Unreachable router -> deterministic straight-line fallback, no network needed.
  const geo = createGeoProvider({ ...config, routerUrl: 'http://127.0.0.1:9', feedTimeoutMs: 500 });
  const { httpServer, ctx } = createServer({
    config, store: createMemoryStore(), overrides: { push: createLogPush(), calls: createLogCalls(), feeds: fakeFeeds(), geo },
  });
  await ctx.auth.seedDemoUsers();
  await new Promise((r) => httpServer.listen(0, r));
  const base = `http://127.0.0.1:${httpServer.address().port}`;
  const sockets = [];
  t.after(async () => { sockets.forEach((s) => s.close()); await ctx.simulation.stop(); httpServer.close(); });

  const login = async (phone) => {
    const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, password: 'demo1234' }) });
    assert.equal(r.status, 200);
    return r.json();
  };
  const open = async (token) => {
    const s = connect(base, { auth: { token }, transports: ['websocket'] });
    sockets.push(s);
    const snap = await waitFor(s, E.STATE_SNAPSHOT);
    return { s, snap };
  };

  const authority = await login('+919000000001');
  const rescue = await login('+919000000002');
  const citizen = await login('+919000000003');
  const dash = await open(authority.token);
  const team = await open(rescue.token);
  const phone3 = await open(citizen.token);
  assert.equal(phone3.snap.people.length, 1, 'citizen snapshot contains only themself');
  assert.ok(dash.snap.people.length >= 2);

  // Unauthenticated sockets are rejected.
  const anon = connect(base, { auth: {}, transports: ['websocket'] });
  sockets.push(anon);
  await new Promise((resolve) => anon.on('connect_error', resolve));

  // Authority starts the simulated earthquake (Japan); both phones get the alert.
  const r = await fetch(`${base}/api/simulation/start`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${authority.token}` },
    body: JSON.stringify({ center: { lat: 35.6762, lng: 139.6503 }, label: 'Japan' }),
  });
  assert.equal(r.status, 200);
  await Promise.all([waitFor(team.s, E.ALERT_NEW), waitFor(phone3.s, E.ALERT_NEW)]);

  // Rescue team shares position; citizen moves: dashboard + rescue see it.
  await emit(team.s, C.LOCATION_UPDATE, { fix: { lat: 13.0827, lng: 80.2807, accuracyM: 5, source: 'gps' } });
  const seenByDash = waitFor(dash.s, E.PERSON_UPDATED, (p) => p.userId === citizen.user.id && p.lastLocation?.lat === 13.0827);
  const seenByTeam = waitFor(team.s, E.PERSON_UPDATED, (p) => p.userId === citizen.user.id && p.lastLocation?.lat === 13.0827);
  const ack = await emit(phone3.s, C.LOCATION_UPDATE, { fix: { lat: 13.0827, lng: 80.2707, accuracyM: 12, source: 'gps' } });
  assert.equal(ack.ok, true);
  assert.ok(ack.data.tracking.intervalMs > 0);
  const [p1] = await Promise.all([seenByDash, seenByTeam]);
  assert.equal(p1.lastLocation.accuracyM, 12);

  // SOS -> rescue:created on rescue phone and dashboard.
  const created = waitFor(team.s, E.RESCUE_CREATED);
  const createdDash = waitFor(dash.s, E.RESCUE_CREATED);
  const sos = await emit(phone3.s, C.CITIZEN_STATUS, { status: 'sos', fix: { lat: 13.0830, lng: 80.2710, accuracyM: 9, source: 'gps' } });
  assert.equal(sos.ok, true);
  const req = await created;
  await createdDash;
  assert.equal(req.status, 'pending');
  assert.equal(req.suggestedTeamId, rescue.user.personId);

  // Citizen can't accept; rescue can.
  const bad = await emit(phone3.s, C.RESCUE_ACCEPT, { requestId: req.id });
  assert.equal(bad.ok, false);
  const citizenSeesAccept = waitFor(phone3.s, E.RESCUE_UPDATED, (x) => x.status === 'accepted');
  const acc = await emit(team.s, C.RESCUE_ACCEPT, { requestId: req.id });
  assert.equal(acc.ok, true);
  await citizenSeesAccept;

  // Directions endpoint falls back to a straight line when OSRM is unreachable.
  const dir = await fetch(`${base}/api/geo/directions?from=13.0827,80.2807&to=13.0830,80.2710`, { headers: { authorization: `Bearer ${rescue.token}` } });
  assert.equal((await dir.json()).provider, 'straight-line');

  await emit(team.s, C.RESCUE_PROGRESS, { requestId: req.id, status: 'en_route' });
  const green = waitFor(dash.s, E.PERSON_UPDATED, (p) => p.userId === citizen.user.id && p.markerStatus === 'safe');
  const done = await emit(team.s, C.RESCUE_PROGRESS, { requestId: req.id, status: 'rescued', note: 'Safe Zone A' });
  assert.equal(done.ok, true);
  assert.equal(done.data.status, 'rescued');
  const person = await green;
  assert.equal(person.selfStatus, 'rescued');

  // Authority places the three designated calls (log provider in tests).
  const calls = await fetch(`${base}/api/calls`, { method: 'POST', headers: { authorization: `Bearer ${authority.token}` } });
  const { results } = await calls.json();
  assert.equal(results.length, 3);
  assert.ok(results.every((x) => x.ok));

  // Exotel's flow fetches the live call script as plain text (token-protected).
  assert.equal((await fetch(`${base}/api/exotel/greeting`)).status, 403);
  const greet = await fetch(`${base}/api/exotel/greeting?key=hook-secret`);
  assert.match(greet.headers.get('content-type'), /text\/plain/);
  assert.match(await greet.text(), /automated emergency call.*Japan.*severity (Normal|Mild|Moderate|High|Severe)/);
  assert.match(await (await fetch(`${base}/api/exotel/greeting?key=hook-secret&lang=ta`)).text(), /அவசர அழைப்பு/);

  // Role checks.
  const forbidden = await fetch(`${base}/api/simulation/start`, { method: 'POST', headers: { authorization: `Bearer ${citizen.token}` } });
  assert.equal(forbidden.status, 403);
});
