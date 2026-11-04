'use strict';
/** SOS -> rescue flow at the service layer (the core demo path). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeCtx } = require('./helpers');
const { destinationPoint } = require('../src/services/geo');

const center = { lat: 13.0827, lng: 80.2707 }; // Chennai
const fixAt = (p) => ({ ...p, accuracyM: 8, source: 'gps', timestamp: new Date().toISOString() });

async function setup() {
  const ctx = await makeCtx();
  await ctx.auth.seedDemoUsers();
  const citizen = await ctx.store.users.findOne({ role: 'citizen' });
  const rescuer = await ctx.store.users.findOne({ role: 'rescue' });
  // Second, farther team to check nearest-team suggestion.
  const far = await ctx.auth.register({ name: 'Bravo', phone: '+919000000009', password: 'secret1', role: 'rescue', teamName: 'Bravo' });
  await ctx.auth.addPushToken(rescuer, 'tok-rescue', 'android');
  await ctx.auth.addPushToken(citizen, 'tok-citizen', 'android');
  await ctx.people.recordLocation(rescuer.personId, fixAt(destinationPoint(center, 90, 2)));
  await ctx.people.recordLocation(far.personId, fixAt(destinationPoint(center, 90, 20)));
  await ctx.people.recordLocation(citizen.personId, fixAt(center));
  return { ctx, citizen: await ctx.store.users.get(citizen._id), rescuer: await ctx.store.users.get(rescuer._id), far };
}

test('SOS creates a pending request, suggests nearest team, notifies rescuers, marks person red', async () => {
  const { ctx, citizen, rescuer } = await setup();
  ctx.bus.events.length = 0;
  const res = await ctx.rescue.handleCitizenStatus(citizen, 'sos', fixAt(destinationPoint(center, 0, 0.1)));

  assert.equal(res.request.status, 'pending');
  assert.equal(res.request.type, 'sos');
  assert.equal(res.request.priority, 'critical');
  assert.equal(res.request.suggestedTeamId, rescuer.personId);
  assert.ok(res.request.location.lat > center.lat, 'request carries the fix sent with the SOS');
  assert.equal(res.person.markerStatus, 'rescue_required');
  assert.ok(res.voice.en && res.voice.ta);

  const created = ctx.bus.events.filter((e) => e.event === 'rescue:created');
  assert.ok(created.some((e) => e.target === 'staff'), 'dashboard + rescue receive rescue:created');
  assert.ok(created.some((e) => e.target === 'user' && e.to === citizen._id));
  assert.ok(ctx.push.sent.some((s) => s.tokens.includes('tok-rescue') && /SOS/.test(s.message.title)));
});

test('accept -> en_route -> on_site -> rescued propagates and turns the person green', async () => {
  const { ctx, citizen, rescuer } = await setup();
  const { request } = await ctx.rescue.handleCitizenStatus(citizen, 'sos');

  const accepted = await ctx.rescue.accept(request.id, rescuer);
  assert.equal(accepted.status, 'accepted');
  assert.equal(accepted.assignedTeamId, rescuer.personId);
  assert.ok(ctx.push.sent.some((s) => s.tokens.includes('tok-citizen') && /assigned/.test(s.message.title)));

  await ctx.rescue.progress(request.id, 'en_route', null, rescuer);
  await ctx.rescue.progress(request.id, 'on_site', null, rescuer);
  ctx.bus.events.length = 0;
  const done = await ctx.rescue.progress(request.id, 'rescued', 'Moved to Safe Zone A', rescuer);

  assert.equal(done.status, 'rescued');
  assert.deepEqual(done.timeline.map((t) => t.status), ['pending', 'accepted', 'en_route', 'on_site', 'rescued']);
  const person = await ctx.store.people.get(citizen.personId);
  assert.equal(person.selfStatus, 'rescued');
  assert.equal(person.markerStatus, 'safe');
  assert.ok(ctx.bus.events.some((e) => e.event === 'person:updated' && e.target === 'staff' && e.payload.markerStatus === 'safe'));
  assert.ok(ctx.bus.events.some((e) => e.event === 'rescue:updated' && e.target === 'staff' && e.payload.status === 'rescued'));
});

test('workflow guards: no double accept, no going backwards, no re-opening', async () => {
  const { ctx, citizen, rescuer, far } = await setup();
  const { request } = await ctx.rescue.handleCitizenStatus(citizen, 'sos');
  await ctx.rescue.accept(request.id, rescuer);
  await assert.rejects(ctx.rescue.accept(request.id, far), /another team/);
  await assert.rejects(ctx.rescue.progress(request.id, 'en_route', null, far), /another team/);
  await ctx.rescue.progress(request.id, 'on_site', null, rescuer);
  await assert.rejects(ctx.rescue.progress(request.id, 'en_route', null, rescuer), /cannot move/);
  await ctx.rescue.progress(request.id, 'rescued', null, rescuer);
  await assert.rejects(ctx.rescue.progress(request.id, 'cancelled', null, rescuer), /already rescued/);
});

test('repeat SOS reuses the open request; Need Help escalates to SOS; I am safe cancels', async () => {
  const { ctx, citizen } = await setup();
  const a = await ctx.rescue.handleCitizenStatus(citizen, 'need_help');
  assert.equal(a.request.priority, 'high');
  const b = await ctx.rescue.handleCitizenStatus(citizen, 'sos');
  assert.equal(b.request.id, a.request.id);
  assert.equal(b.request.type, 'sos');
  assert.equal(b.request.priority, 'critical');
  assert.equal(await ctx.store.requests.count({}), 1);
  await ctx.rescue.handleCitizenStatus(citizen, 'safe');
  const req = await ctx.store.requests.get(a.request.id);
  assert.equal(req.status, 'cancelled');
});

test('family missing-person report creates a non-app person and a request; rescue verification closes it', async () => {
  const { ctx, rescuer, citizen } = await setup();
  const out = await ctx.rescue.fileReport({
    kind: 'family_missing', name: 'Ravi', description: 'Elderly, last seen at market', lastSeen: { lat: 13.09, lng: 80.28 },
    homeAddress: { text: '12 Beach Rd', lat: 13.2, lng: 80.3 },
  }, citizen);
  assert.equal(out.person.origin, 'family_report');
  assert.equal(out.person.lastLocation.source, 'reported');
  assert.notEqual(out.person.lastLocation.lat, 13.2, 'home address is never used as current location');
  assert.equal(out.request.type, 'missing_person');
  const verified = await ctx.rescue.verify(out.person.id, 'safe', null, rescuer);
  assert.equal(verified.verified, true);
  assert.equal(verified.markerStatus, 'safe');
  assert.equal((await ctx.store.requests.get(out.request.id)).status, 'rescued');
});
