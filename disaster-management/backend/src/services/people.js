'use strict';
/**
 * Person tracking: location ingestion, danger/safe-zone evaluation, map
 * marker status and proximity warnings.
 *
 * Location rules (requirement 6):
 *  - Devices sample on the severity interval (not continuously); the server
 *    stores each fix with its accuracy, source and device timestamp.
 *  - With GPS off the device sends an OS last-known fix or a coarse network
 *    fix, labelled by `source` and `accuracyM`. Old fixes go Grey.
 *  - homeAddress is stored for reference only and is NEVER copied into
 *    lastLocation. FLAG: the source notes were unclear here; this is the
 *    reference-address approach the brief prescribes.
 */
const EVENTS = require('../../../shared/events.json').serverToClient;
const S = require('./serialize');
const T = require('./alertTemplates');
const { pointInPolygon, distanceToPolygonKm, haversineKm } = require('./geo');
const { computeMarkerStatus, staleAfterMsForInterval } = require('./markerStatus');
const { normalizeFix, OPEN_REQUEST_STATUSES } = require('./factories');

class PeopleService {
  constructor(ctx) {
    this.ctx = ctx;
    this.lastWarningKey = new Map(); // personId -> key, to avoid repeating the same warning
  }

  staleAfterMs() { return staleAfterMsForInterval(this.ctx.pipeline.currentTracking().intervalMs); }

  /** Zone evaluation for a point against the active zones. */
  evaluate(point) {
    const zones = this.ctx.runtime.zones || [];
    const danger = zones.filter((z) => z.type === 'danger');
    const safe = zones.filter((z) => z.type === 'safe');
    let nearestDanger = null;
    for (const z of danger) {
      const d = distanceToPolygonKm(point, z.geometry);
      if (!nearestDanger || d < nearestDanger.distanceKm) nearestDanger = { zone: z, distanceKm: d };
    }
    const nearestSafe = safe
      .map((z) => ({ id: z._id, name: z.name, center: z.center, distanceKm: haversineKm(point, z.center) }))
      .sort((a, b) => a.distanceKm - b.distanceKm)[0] || null;
    const insideSafe = safe.find((z) => pointInPolygon(point, z.geometry)) || null;
    let zoneState = 'clear';
    if (nearestDanger && nearestDanger.distanceKm === 0) zoneState = 'inside_danger';
    else if (nearestDanger && nearestDanger.distanceKm <= this.ctx.config.dangerWarningBufferKm) zoneState = 'approaching_danger';
    return { zoneState, nearestDanger, nearestSafe, insideSafe };
  }

  async hasOpenRequest(personId) {
    return (await this.ctx.store.requests.count({ personId, status: { $in: OPEN_REQUEST_STATUSES } })) > 0;
  }

  /** Recompute derived fields, persist, broadcast. Returns { person, evaluation }. */
  async refresh(personId, patch = {}) {
    const { store, bus } = this.ctx;
    const cur = await store.people.get(personId);
    if (!cur) throw new Error('person not found');
    const next = { ...cur, ...patch };
    const evaluation = next.lastLocation ? this.evaluate(next.lastLocation) : null;
    next.zoneState = evaluation ? evaluation.zoneState : 'clear';
    Object.assign(next, computeMarkerStatus(next, {
      hasOpenRequest: await this.hasOpenRequest(personId),
      staleAfterMs: this.staleAfterMs(),
    }));
    const changed = ['markerStatus', 'locationStale', 'zoneState'].some((k) => next[k] !== cur[k]) || Object.keys(patch).length > 0;
    const person = changed
      ? await store.people.update(personId, { ...patch, zoneState: next.zoneState, markerStatus: next.markerStatus, locationStale: next.locationStale })
      : cur;
    if (changed) {
      const wire = S.person(person);
      bus.toStaff(EVENTS.PERSON_UPDATED, wire);
      bus.toUser(person.userId, EVENTS.PERSON_UPDATED, wire);
    }
    return { person, evaluation };
  }

  async recordLocation(personId, rawFix, defaults = {}) {
    const fix = normalizeFix(rawFix, defaults);
    if (!fix) throw new Error('invalid location fix');
    const cur = await this.ctx.store.people.get(personId);
    if (!cur) throw new Error('person not found');
    // Ignore out-of-order fixes (e.g. a delayed background upload).
    if (cur.lastLocation && Date.parse(cur.lastLocation.timestamp) > Date.parse(fix.timestamp)) {
      return { person: cur, ignored: true };
    }
    await this.ctx.store.locationPings.insert({ personId, fix });
    const result = await this.refresh(personId, { lastLocation: fix });
    await this.maybeWarn(result.person, result.evaluation);
    return result;
  }

  /** Danger-zone proximity warnings, including people sheltering in a safe zone. */
  async maybeWarn(person, evaluation) {
    if (!evaluation || person.kind !== 'citizen' || !person.userId) return null;
    const severity = this.ctx.runtime.currentSeverity;
    const { zoneState, nearestDanger, nearestSafe, insideSafe } = evaluation;
    let warning = null;
    if (zoneState === 'inside_danger') {
      warning = { kind: 'inside_danger', zone: nearestDanger.zone, distanceKm: 0, message: T.insideDanger({ safeZone: nearestSafe }) };
    } else if (insideSafe && nearestDanger) {
      warning = { kind: 'safe_zone_notice', zone: nearestDanger.zone, distanceKm: nearestDanger.distanceKm,
        message: T.safeZoneNotice({ zoneName: insideSafe.name, distanceKm: nearestDanger.distanceKm }) };
    } else if (zoneState === 'approaching_danger') {
      warning = { kind: 'approaching_danger', zone: nearestDanger.zone, distanceKm: nearestDanger.distanceKm,
        message: T.approachingDanger({ distanceKm: nearestDanger.distanceKm }) };
    }
    if (!warning) { this.lastWarningKey.delete(person._id); return null; }
    const key = `${warning.kind}:${warning.zone._id}:${severity}`;
    if (this.lastWarningKey.get(person._id) === key) return null;
    this.lastWarningKey.set(person._id, key);

    const payload = {
      personId: person._id,
      zoneId: warning.zone._id,
      kind: warning.kind,
      distanceKm: Math.round(warning.distanceKm * 10) / 10,
      nearestSafeZone: nearestSafe ? { ...nearestSafe, distanceKm: Math.round(nearestSafe.distanceKm * 10) / 10 } : null,
      message: warning.message,
    };
    this.ctx.bus.toUser(person.userId, EVENTS.ZONE_WARNING, payload);
    await this.ctx.notifier.pushToUserId(person.userId, {
      title: warning.kind === 'safe_zone_notice' ? 'Stay in your safe zone' : 'Danger zone warning',
      body: warning.message.en,
      data: { type: 'zone_warning', kind: warning.kind, voiceEn: warning.message.en, voiceTa: warning.message.ta },
    });
    return payload;
  }

  async reevaluateAll() {
    for (const p of await this.ctx.store.people.find({})) {
      const { person, evaluation } = await this.refresh(p._id);
      await this.maybeWarn(person, evaluation);
    }
  }

  /** Periodic job: flip outdated locations to Grey (and back). */
  async sweepStale() {
    for (const p of await this.ctx.store.people.find({})) await this.refresh(p._id);
  }
}

module.exports = { PeopleService };
