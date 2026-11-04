'use strict';
/**
 * The disaster pipeline shared by Live Mode and Simulation Mode (requirement
 * 2). Whatever produced the event (USGS feed, manual ingest, simulation
 * engine) calls upsertDisaster(); zones, alerts, push notifications, tracking
 * interval and people re-evaluation are identical in both modes.
 */
const EVENTS = require('../../../shared/events.json').serverToClient;
const S = require('./serialize');
const { severityForMagnitude, intervalMsForSeverity, affectedRadiusKm } = require('./severity');
const { buildZones } = require('./zones');
const { haversineKm } = require('./geo');
const T = require('./alertTemplates');
const { OPEN_REQUEST_STATUSES } = require('./factories');

class Pipeline {
  constructor(ctx) { this.ctx = ctx; }

  currentTracking() {
    const { runtime, config } = this.ctx;
    const severity = runtime.currentSeverity || 'Normal';
    return { severity, intervalMs: intervalMsForSeverity(severity, config.trackingTimeScale[runtime.mode] || 1) };
  }

  async activeDisaster() {
    const id = this.ctx.runtime.activeDisasterId;
    return id ? this.ctx.store.disasters.get(id) : null;
  }

  async setMode(mode) {
    if (!['live', 'simulation'].includes(mode)) throw new Error('mode must be live or simulation');
    const { runtime, bus } = this.ctx;
    if (runtime.mode === mode) return;
    await this.ctx.simulation.stop();
    runtime.mode = mode;
    bus.toAll(EVENTS.MODE_CHANGED, { mode });
    bus.toAll(EVENTS.TRACKING_INTERVAL, this.currentTracking());
  }

  /**
   * Create the active disaster or update it (same event, new magnitude).
   * input: { type, source, label, epicenter:{lat,lng}, magnitude, feedSummary? }
   */
  async upsertDisaster(input) {
    const { store, runtime, bus } = this.ctx;
    const magnitude = Number(input.magnitude);
    const severity = severityForMagnitude(magnitude);
    const fields = {
      type: input.type || 'earthquake',
      source: input.source || 'simulated',
      mode: runtime.mode,
      label: input.label || 'Unnamed event',
      epicenter: { lat: Number(input.epicenter.lat), lng: Number(input.epicenter.lng) },
      magnitude,
      severity,
      affectedRadiusKm: affectedRadiusKm(magnitude),
      status: 'active',
    };
    if (input.feedSummary) fields.feedSummary = input.feedSummary;

    let disaster = await this.activeDisaster();
    const prevSeverity = disaster?.severity || null;
    const sameEvent = disaster && disaster.status === 'active' && haversineKm(disaster.epicenter, fields.epicenter) < 1;
    if (sameEvent) {
      disaster = await store.disasters.update(disaster._id, fields);
    } else {
      if (disaster) await this.endDisaster({ silent: true });
      disaster = await store.disasters.insert({ ...fields, feedSummary: fields.feedSummary || [], startedAt: new Date().toISOString() });
    }
    runtime.activeDisasterId = disaster._id;
    runtime.currentSeverity = severity;

    await store.zones.removeMany({ disasterId: disaster._id });
    runtime.zones = [];
    for (const z of buildZones(disaster)) runtime.zones.push(await store.zones.insert(z));

    bus.toAll(EVENTS.DISASTER_UPDATED, S.disaster(disaster));
    bus.toAll(EVENTS.ZONES_UPDATED, runtime.zones.map(S.zone));
    if (prevSeverity !== severity || !sameEvent) {
      bus.toAll(EVENTS.TRACKING_INTERVAL, this.currentTracking());
      await this.issueAlert(T.earthquakeAlert(disaster), disaster);
    }
    await this.ctx.people.reevaluateAll();
    return disaster;
  }

  async issueAlert(template, disaster) {
    const { store, bus, notifier } = this.ctx;
    const doc = await store.alerts.insert({
      disasterId: disaster?._id || null,
      severity: disaster?.severity || this.currentTracking().severity,
      ...template,
    });
    bus.toAll(EVENTS.ALERT_NEW, S.alert(doc));
    await notifier.pushAlert(doc, disaster);
    return doc;
  }

  /** Manual alert from the authority (push + Tamil/English voice on devices). */
  async sendAuthorityAlert(message) {
    const disaster = await this.activeDisaster();
    const tpl = message
      ? T.customAlert({ message, severity: disaster?.severity || 'Normal' })
      : disaster ? T.earthquakeAlert(disaster) : null;
    if (!tpl) throw new Error('No active disaster: provide a message');
    return this.issueAlert(tpl, disaster);
  }

  async endDisaster({ silent = false } = {}) {
    const { store, runtime, bus } = this.ctx;
    const d = await this.activeDisaster();
    if (d) {
      await store.disasters.update(d._id, { status: 'ended' });
      await store.zones.removeMany({ disasterId: d._id });
    }
    runtime.activeDisasterId = null;
    runtime.currentSeverity = 'Normal';
    runtime.zones = [];
    if (!silent) {
      bus.toAll(EVENTS.DISASTER_UPDATED, null);
      bus.toAll(EVENTS.ZONES_UPDATED, []);
      bus.toAll(EVENTS.TRACKING_INTERVAL, this.currentTracking());
      await this.ctx.people.reevaluateAll();
    }
  }

  async snapshotFor(user) {
    const { store, runtime } = this.ctx;
    const disaster = await this.activeDisaster();
    const alerts = (await store.alerts.find({})).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20);
    let people;
    let requests;
    if (user.role === 'citizen') {
      const me = user.personId ? await store.people.get(user.personId) : null;
      people = me ? [me] : [];
      requests = me ? await store.requests.find({ personId: me._id }) : [];
    } else {
      people = await store.people.find({});
      const all = await store.requests.find({});
      const open = all.filter((r) => OPEN_REQUEST_STATUSES.includes(r.status));
      const closed = all.filter((r) => !OPEN_REQUEST_STATUSES.includes(r.status))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 30);
      requests = [...open, ...closed];
    }
    return {
      mode: runtime.mode,
      disaster: S.disaster(disaster),
      zones: (runtime.zones || []).map(S.zone),
      people: people.map(S.person),
      requests: requests.map(S.request),
      alerts: alerts.map(S.alert),
      tracking: this.currentTracking(),
    };
  }
}

module.exports = { Pipeline };
