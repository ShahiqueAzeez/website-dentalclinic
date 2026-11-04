'use strict';
/** REST API. Real-time traffic uses Socket.IO (see ../socket.js). */
const express = require('express');
const S = require('../services/serialize');
const { centroid } = require('../services/geo');
const { isStale } = require('../services/markerStatus');

function apiRouter(ctx) {
  const r = express.Router();
  const { auth, pipeline, people, rescue, simulation, live, geo, callService, store } = ctx;

  const authed = async (req, _res, next) => {
    const h = req.get('authorization') || '';
    req.user = await auth.verify(h.startsWith('Bearer ') ? h.slice(7) : null);
    next();
  };
  const allow = (...roles) => (req, res, next) => (roles.includes(req.user.role) ? next() : res.status(403).json({ error: `requires role: ${roles.join(' or ')}` }));
  const point = (s) => {
    const [lat, lng] = String(s || '').split(',').map(Number);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw Object.assign(new Error('expected "lat,lng"'), { status: 400 });
    return { lat, lng };
  };

  // --- auth ---
  r.post('/auth/register', async (req, res) => {
    const { name, phone, password, role, teamName, homeAddress } = req.body || {};
    const user = await auth.register({ name, phone, password, role, teamName, homeAddress });
    res.status(201).json({ token: auth.sign(user), user: S.user(user) });
  });
  r.post('/auth/login', async (req, res) => res.json(await auth.login(req.body || {})));

  // Public plain-text greeting for Exotel's Greeting applet ("read text from
  // URL"). Exotel cannot send a JWT, so protect it with EXOTEL_WEBHOOK_TOKEN.
  r.get('/exotel/greeting', async (req, res) => {
    const token = ctx.config.exotel.webhookToken;
    if (token && req.query.key !== token) return res.status(403).type('text/plain').send('forbidden');
    const script = await callService.currentScript();
    const lang = req.query.lang;
    const text = lang === 'ta' ? script.ta : lang === 'both' ? `${script.en} ${script.ta}` : script.en;
    res.type('text/plain; charset=utf-8').send(text);
  });
  r.get('/auth/me', authed, (req, res) => res.json({ user: S.user(req.user) }));

  // --- device (any role) ---
  r.post('/me/push-token', authed, async (req, res) => {
    await auth.addPushToken(req.user, req.body?.token, req.body?.platform);
    res.json({ ok: true });
  });
  // HTTP twin of the location:update socket event (used by background tasks).
  r.post('/me/location', authed, async (req, res) => {
    if (!req.user.personId) return res.status(400).json({ error: 'no person record' });
    const { person } = await people.recordLocation(req.user.personId, req.body?.fix);
    res.json({ person: S.person(person), tracking: pipeline.currentTracking() });
  });
  r.post('/me/status', authed, allow('citizen'), async (req, res) => {
    res.json(await rescue.handleCitizenStatus(req.user, req.body?.status, req.body?.fix));
  });
  r.get('/state', authed, async (req, res) => res.json(await pipeline.snapshotFor(req.user)));

  // --- authority ---
  r.post('/mode', authed, allow('authority'), async (req, res) => {
    await pipeline.setMode(req.body?.mode);
    res.json({ mode: ctx.runtime.mode });
  });
  r.get('/geo/geocode', authed, allow('authority'), async (req, res) => res.json(await geo.geocode(String(req.query.q || ''))));
  r.get('/geo/info', authed, allow('authority'), async (req, res) => {
    res.json({ readings: await live.preview(point(`${req.query.lat},${req.query.lng}`)) });
  });
  r.get('/simulation', authed, (req, res) => res.json(simulation.status()));
  r.post('/simulation/start', authed, allow('authority'), async (req, res) => {
    const { center, label, anchor } = req.body || {};
    let c = center;
    let lbl = label;
    if (anchor === 'devices') {
      // Centre the quake on registered devices so phones in the room are inside the zone.
      const fixes = (await store.people.find({ origin: 'app', kind: 'citizen' }))
        .map((p) => p.lastLocation).filter((f) => f && !isStale(f, 24 * 3600 * 1000));
      const mid = centroid(fixes);
      if (mid) { c = mid; lbl = `${label || 'Simulated earthquake'} (centred on devices)`; }
    }
    if (!c) return res.status(400).json({ error: 'center {lat,lng} required (or anchor=devices with located devices)' });
    if (ctx.runtime.mode !== 'simulation') await pipeline.setMode('simulation');
    res.json(await simulation.start({ center: c, label: lbl, source: 'simulated', withSimulatedPeople: true }));
  });
  r.post('/simulation/stop', authed, allow('authority'), async (req, res) => res.json(await simulation.stop()));
  r.post('/simulation/reset', authed, allow('authority'), async (req, res) => res.json(await simulation.reset()));
  r.post('/live/scan', authed, allow('authority'), async (req, res) => {
    if (ctx.runtime.mode !== 'live') await pipeline.setMode('live');
    res.json(await live.scan(req.body || {}));
  });
  r.post('/ingest', authed, allow('authority'), async (req, res) => res.json(await live.ingest(req.body || {})));
  r.post('/alerts', authed, allow('authority'), async (req, res) => res.json(S.alert(await pipeline.sendAuthorityAlert(req.body?.message))));
  r.post('/disaster/end', authed, allow('authority'), async (req, res) => { await simulation.stop(); await pipeline.endDisaster(); res.json({ ok: true }); });
  r.post('/calls', authed, allow('authority'), async (req, res) => res.json({ results: await callService.callDesignatedNumbers() }));

  // --- rescue ---
  r.get('/geo/directions', authed, allow('rescue', 'authority'), async (req, res) => {
    res.json(await geo.directions(point(req.query.from), point(req.query.to), req.query.mode === 'walking' ? 'walking' : 'driving'));
  });
  r.post('/rescue/:id/accept', authed, allow('rescue'), async (req, res) => res.json(await rescue.accept(req.params.id, req.user)));
  r.post('/rescue/:id/progress', authed, allow('rescue', 'authority'), async (req, res) => {
    res.json(await rescue.progress(req.params.id, req.body?.status, req.body?.note, req.user));
  });
  r.post('/people/:id/verify', authed, allow('rescue'), async (req, res) => {
    res.json(await rescue.verify(req.params.id, req.body?.outcome, req.body?.fix, req.user));
  });

  // --- non-app users: family / community reports (any signed-in role) ---
  r.post('/reports', authed, async (req, res) => res.status(201).json(await rescue.fileReport(req.body || {}, req.user)));

  return r;
}

module.exports = { apiRouter };
