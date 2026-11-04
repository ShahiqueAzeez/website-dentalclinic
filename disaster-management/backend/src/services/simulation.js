'use strict';
/**
 * Simulation engine: drives the fictional earthquake progression from
 * shared/severity.json through the SAME pipeline as live data, and (in
 * Simulation Mode) moves simulated people with a seeded random walk using the
 * same location ingestion as real devices.
 */
const { PROGRESSION } = require('./severity');
const { destinationPoint } = require('./geo');
const { newPerson } = require('./factories');
const EVENTS = require('../../../shared/events.json').serverToClient;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class SimulationEngine {
  constructor(ctx, timers = { setTimeout, clearTimeout, setInterval, clearInterval }) {
    this.ctx = ctx;
    this.timers = timers;
    this.handles = [];
    this.ticker = null;
    this.state = { running: false, step: -1, startedAt: null, center: null, label: null, source: null };
  }

  status() { return { ...this.state, steps: PROGRESSION }; }

  /**
   * opts: { center:{lat,lng}, label, source: 'simulated'|'simulated_fallback', withSimulatedPeople }
   */
  async start(opts) {
    await this.stop();
    const { config } = this.ctx;
    const center = { lat: Number(opts.center.lat), lng: Number(opts.center.lng) };
    if (!Number.isFinite(center.lat) || !Number.isFinite(center.lng)) throw new Error('center lat/lng required');
    this.state = {
      running: true, step: -1, startedAt: new Date().toISOString(), center, label: opts.label || 'Simulated earthquake',
      source: opts.source || 'simulated',
    };
    if (opts.withSimulatedPeople) await this.spawnPeople(center);

    PROGRESSION.forEach((step, i) => {
      const run = () => this.applyStep(i).catch((err) => console.error('[sim] step failed', err));
      if (step.atSeconds === 0) this.handles.push(Promise.resolve().then(run));
      else this.handles.push(this.timers.setTimeout(run, step.atSeconds * config.sim.timeScale * 1000));
    });
    await this.handles[0]; // step 0 applied before start() resolves
    if (opts.withSimulatedPeople) {
      this.ticker = this.timers.setInterval(() => this.movePeople().catch((e) => console.error('[sim] move failed', e)), config.sim.tickMs);
    }
    return this.status();
  }

  async applyStep(i) {
    if (!this.state.running) return;
    const step = PROGRESSION[i];
    this.state.step = i;
    await this.ctx.pipeline.upsertDisaster({
      type: 'earthquake',
      source: this.state.source,
      label: this.state.label,
      epicenter: this.state.center,
      magnitude: step.magnitude,
    });
    if (i === PROGRESSION.length - 1) this.state.completedAt = new Date().toISOString();
  }

  async spawnPeople(center) {
    const { store, config, people } = this.ctx;
    this.rng = mulberry32(config.sim.seed);
    await store.people.removeMany({ origin: 'simulated' });
    for (let i = 0; i < config.sim.peopleCount; i += 1) {
      const p = await store.people.insert(newPerson({ name: `Sim resident ${i + 1}`, origin: 'simulated' }));
      const pos = destinationPoint(center, this.rng() * 360, 1 + this.rng() * 34);
      await people.recordLocation(p._id, { ...pos, accuracyM: 15, source: 'simulated' });
    }
  }

  async movePeople() {
    const { store, people } = this.ctx;
    for (const p of await store.people.find({ origin: 'simulated' })) {
      if (!p.lastLocation || p.selfStatus === 'rescued') continue;
      const next = destinationPoint(p.lastLocation, this.rng() * 360, 0.05 + this.rng() * 0.25);
      await people.recordLocation(p._id, { ...next, accuracyM: 10 + Math.round(this.rng() * 20), source: 'simulated' });
    }
  }

  async stop() {
    for (const h of this.handles) if (h && typeof h.then !== 'function') this.timers.clearTimeout(h);
    this.handles = [];
    if (this.ticker) this.timers.clearInterval(this.ticker);
    this.ticker = null;
    this.state.running = false;
    return this.status();
  }

  /** Stop, end the event and remove simulated people. */
  async reset() {
    await this.stop();
    const { store, bus } = this.ctx;
    await this.ctx.pipeline.endDisaster();
    const sim = await store.people.find({ origin: 'simulated' });
    await store.people.removeMany({ origin: 'simulated' });
    if (sim.length) bus.toStaff(EVENTS.STATE_REFRESH, {}); // clients re-fetch the snapshot
    this.state = { running: false, step: -1, startedAt: null, center: null, label: null, source: null };
    return this.status();
  }
}

module.exports = { SimulationEngine, mulberry32 };
