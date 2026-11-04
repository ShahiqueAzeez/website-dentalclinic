'use strict';
/**
 * SOS -> rescue workflow (the core demo):
 *   citizen SOS / Need Help -> RescueRequest(pending), nearest free team
 *   suggested, every rescue device notified (socket + FCM) -> a team accepts
 *   -> en_route -> on_site -> rescued. Rescued flips the person Green and the
 *   update reaches the dashboard, the rescue app and the citizen in real time.
 */
const EVENTS = require('../../../shared/events.json').serverToClient;
const S = require('./serialize');
const T = require('./alertTemplates');
const { haversineKm } = require('./geo');
const { newRescueRequest, newPerson, OPEN_REQUEST_STATUSES } = require('./factories');

const ORDER = ['pending', 'accepted', 'en_route', 'on_site', 'rescued'];
const ACTIVE_FOR_TEAM = ['accepted', 'en_route', 'on_site'];
const PRIORITY = { sos: 'critical', missing_person: 'high', need_help: 'high' };

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

class RescueService {
  constructor(ctx) { this.ctx = ctx; }

  async openRequestFor(personId) {
    return this.ctx.store.requests.findOne({ personId, status: { $in: OPEN_REQUEST_STATUSES } });
  }

  emit(req, citizenUserId) {
    const wire = S.request(req);
    this.ctx.bus.toStaff(EVENTS.RESCUE_UPDATED, wire);
    this.ctx.bus.toUser(citizenUserId, EVENTS.RESCUE_UPDATED, wire);
  }

  /** Nearest rescue team with a fresh location and no active mission. */
  async nearestAvailableTeam(location) {
    const { store } = this.ctx;
    const teams = await store.people.find({ kind: 'rescue_team' });
    const busy = new Set((await store.requests.find({ status: { $in: ACTIVE_FOR_TEAM } })).map((r) => r.assignedTeamId));
    const free = teams.filter((t) => !busy.has(t._id) && t.lastLocation && !t.locationStale);
    if (!location || !free.length) return free[0] || null;
    return free.sort((a, b) => haversineKm(a.lastLocation, location) - haversineKm(b.lastLocation, location))[0];
  }

  /** Called for "I'm Safe" / "Need Help" / "SOS" from the citizen app. */
  async handleCitizenStatus(user, status, fix) {
    const { people, store } = this.ctx;
    if (!['safe', 'need_help', 'sos'].includes(status)) throw new HttpError(400, 'invalid status');
    if (!user.personId) throw new HttpError(400, 'user has no person record');
    if (fix) await people.recordLocation(user.personId, fix);

    if (status === 'safe') {
      const open = await this.openRequestFor(user.personId);
      if (open && open.type !== 'missing_person') {
        const req = await this.transition(open, 'cancelled', { by: user._id, note: 'Citizen reported safe' });
        this.emit(req, user._id);
      }
      const { person } = await people.refresh(user.personId, { selfStatus: 'safe' });
      return { person: S.person(person), request: null, voice: null };
    }

    await people.refresh(user.personId, { selfStatus: status });
    const person = await store.people.get(user.personId);
    const request = await this.openOrEscalate(person, status, { by: user._id });
    return { person: S.person(await store.people.get(user.personId)), request: S.request(request), voice: T.sosReceived() };
  }

  /** Creates a request, or escalates an existing open one (need_help -> sos). */
  async openOrEscalate(person, type, { by = null, note = null } = {}) {
    const { store, bus, notifier, people, runtime } = this.ctx;
    const existing = await this.openRequestFor(person._id);
    if (existing) {
      if (type === 'sos' && existing.type !== 'sos') {
        const req = await store.requests.update(existing._id, {
          type: 'sos',
          priority: 'critical',
          location: person.lastLocation || existing.location,
          timeline: [...existing.timeline, { at: new Date().toISOString(), status: existing.status, by, note: 'Escalated to SOS' }],
        });
        this.emit(req, person.userId);
        await this.notifyRescuers(req, person);
        return req;
      }
      if (person.lastLocation) {
        const req = await store.requests.update(existing._id, { location: person.lastLocation });
        this.emit(req, person.userId);
        return req;
      }
      return existing;
    }
    const team = await this.nearestAvailableTeam(person.lastLocation);
    const req = await store.requests.insert(newRescueRequest({
      personId: person._id,
      personName: person.name,
      type,
      priority: PRIORITY[type],
      location: person.lastLocation,
      suggestedTeamId: team ? team._id : null,
      disasterId: runtime.activeDisasterId || null,
      timeline: [{ at: new Date().toISOString(), status: 'pending', by, note: note || `${type.toUpperCase()} raised` }],
    }));
    const wire = S.request(req);
    bus.toStaff(EVENTS.RESCUE_CREATED, wire);
    bus.toUser(person.userId, EVENTS.RESCUE_CREATED, wire);
    await people.refresh(person._id); // marker -> Red
    await this.notifyRescuers(req, person, team);
    return req;
  }

  async notifyRescuers(req, person, team) {
    const loc = req.location;
    const where = loc ? `${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)} (±${loc.accuracyM ?? '?'} m, ${loc.source})` : 'location unknown';
    await this.ctx.notifier.pushToRole('rescue', {
      title: `${req.type === 'sos' ? 'SOS' : req.type === 'missing_person' ? 'Missing person' : 'Help needed'}: ${person.name}`,
      body: `${where}${team ? ` · suggested team: ${team.name}` : ''}`,
      data: { type: 'rescue_request', requestId: req._id },
    });
  }

  async transition(req, status, { by = null, note = null, patch = {} } = {}) {
    if (!OPEN_REQUEST_STATUSES.includes(req.status)) throw new HttpError(409, `request already ${req.status}`);
    if (status !== 'cancelled' && ORDER.indexOf(status) <= ORDER.indexOf(req.status)) {
      throw new HttpError(409, `cannot move from ${req.status} to ${status}`);
    }
    return this.ctx.store.requests.update(req._id, {
      ...patch,
      status,
      timeline: [...req.timeline, { at: new Date().toISOString(), status, by, note }],
    });
  }

  async teamPersonFor(user) {
    if (user.role !== 'rescue' || !user.personId) throw new HttpError(403, 'rescue team account required');
    return this.ctx.store.people.get(user.personId);
  }

  async accept(requestId, user) {
    const { store, notifier } = this.ctx;
    const team = await this.teamPersonFor(user);
    const req = await store.requests.get(requestId);
    if (!req) throw new HttpError(404, 'request not found');
    if (req.status !== 'pending') {
      if (req.assignedTeamId === team._id) return S.request(req); // idempotent
      throw new HttpError(409, 'already accepted by another team');
    }
    const updated = await this.transition(req, 'accepted', { by: user._id, note: `Accepted by ${team.name}`, patch: { assignedTeamId: team._id } });
    const person = await store.people.get(req.personId);
    this.emit(updated, person?.userId);
    await notifier.pushToUserId(person?.userId, {
      title: 'Rescue team assigned',
      body: `${team.name} accepted your request and is on the way.`,
      data: { type: 'rescue_update', requestId, status: 'accepted' },
    });
    return S.request(updated);
  }

  async progress(requestId, status, note, user) {
    const { store, people, notifier } = this.ctx;
    if (!['en_route', 'on_site', 'rescued', 'cancelled'].includes(status)) throw new HttpError(400, 'invalid status');
    const req = await store.requests.get(requestId);
    if (!req) throw new HttpError(404, 'request not found');
    let patch = {};
    if (user.role === 'rescue') {
      const team = await this.teamPersonFor(user);
      if (req.assignedTeamId && req.assignedTeamId !== team._id) throw new HttpError(403, 'assigned to another team');
      if (!req.assignedTeamId) patch = { assignedTeamId: team._id }; // implicit accept
    } else if (user.role !== 'authority') {
      throw new HttpError(403, 'not allowed');
    }
    const updated = await this.transition(req, status, { by: user._id, note: note || null, patch });
    const person = await store.people.get(req.personId);
    if (status === 'rescued') {
      await people.refresh(req.personId, { selfStatus: 'rescued', verified: true }); // marker -> Green
    } else {
      await people.refresh(req.personId);
    }
    this.emit(updated, person?.userId);
    const human = { en_route: 'is on the way', on_site: 'has arrived at your location', rescued: 'marked you as rescued', cancelled: 'closed the request' };
    await notifier.pushToUserId(person?.userId, {
      title: 'Rescue update', body: `The rescue team ${human[status]}.`, data: { type: 'rescue_update', requestId, status },
    });
    return S.request(updated);
  }

  /**
   * Non-app users (requirement 6): family missing-person reports and
   * community sightings. A report with a phone matching an existing person is
   * attached to that person instead of creating a duplicate.
   */
  async fileReport(input, reporter) {
    const { store, people } = this.ctx;
    const kind = input.kind === 'community_sighting' ? 'community_sighting' : 'family_missing';
    if (!input.name) throw new HttpError(400, 'name is required');
    let person = input.phone ? await store.people.findOne({ phone: input.phone }) : null;
    if (!person) {
      person = await store.people.insert(newPerson({
        name: input.name,
        phone: input.phone || null,
        origin: kind === 'family_missing' ? 'family_report' : 'community_report',
        homeAddress: input.homeAddress || null, // reference only
      }));
    }
    const lastSeen = input.lastSeen ? { ...input.lastSeen, source: 'reported' } : null;
    if (lastSeen) await people.recordLocation(person._id, lastSeen, { source: 'reported' });
    else await people.refresh(person._id);
    const report = await store.reports.insert({
      kind, personId: person._id, reporterUserId: reporter?._id || null, reporterName: input.reporterName || reporter?.name || null,
      reporterPhone: input.reporterPhone || reporter?.phone || null, description: input.description || '', lastSeen,
    });
    let request = null;
    if (kind === 'family_missing' || input.needsHelp) {
      request = await this.openOrEscalate(await store.people.get(person._id), kind === 'family_missing' ? 'missing_person' : 'need_help',
        { by: reporter?._id || null, note: `${kind === 'family_missing' ? 'Family' : 'Community'} report: ${input.description || 'no details'}` });
    }
    return { reportId: report._id, person: S.person(await store.people.get(person._id)), request: request && S.request(request) };
  }

  /** Rescue-team field verification of a person (app or non-app). */
  async verify(personId, outcome, fix, user) {
    const { store, people } = this.ctx;
    const team = await this.teamPersonFor(user);
    const person = await store.people.get(personId);
    if (!person) throw new HttpError(404, 'person not found');
    if (fix) await people.recordLocation(personId, { ...fix, source: 'reported' }, { source: 'reported' });
    const note = { at: new Date().toISOString(), by: team.name, text: `Verified ${outcome}` };
    if (outcome === 'safe') {
      const open = await this.openRequestFor(personId);
      if (open) this.emit(await this.transition(open, 'rescued', { by: user._id, note: `Verified safe by ${team.name}` }), person.userId);
      await people.refresh(personId, { verified: true, selfStatus: 'safe', notes: [...(person.notes || []), note] });
    } else if (outcome === 'needs_rescue') {
      await people.refresh(personId, { verified: true, notes: [...(person.notes || []), note] });
      await this.openOrEscalate(await store.people.get(personId), 'need_help', { by: user._id, note: `Field verification by ${team.name}` });
    } else {
      throw new HttpError(400, 'outcome must be safe or needs_rescue');
    }
    return S.person(await store.people.get(personId));
  }
}

module.exports = { RescueService, HttpError };
