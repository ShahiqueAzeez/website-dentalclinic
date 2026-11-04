'use strict';
/** Wires every service onto one context object (simple manual DI). */
const { Notifier } = require('./notifier');
const { Pipeline } = require('./pipeline');
const { PeopleService } = require('./people');
const { RescueService } = require('./rescue');
const { CallService } = require('./calls');
const { SimulationEngine } = require('./simulation');
const { LiveModeService } = require('./liveMode');
const { AuthService } = require('./auth');

function createContext({ config, store, bus, push, calls, geo, feeds, timers }) {
  const ctx = {
    config, store, bus, push, calls, geo, feeds,
    runtime: { mode: config.defaultMode || 'simulation', activeDisasterId: null, currentSeverity: 'Normal', zones: [] },
  };
  ctx.notifier = new Notifier(ctx);
  ctx.pipeline = new Pipeline(ctx);
  ctx.people = new PeopleService(ctx);
  ctx.rescue = new RescueService(ctx);
  ctx.callService = new CallService(ctx);
  ctx.simulation = new SimulationEngine(ctx, timers);
  ctx.live = new LiveModeService(ctx);
  ctx.auth = new AuthService(ctx);

  /** After a restart with MongoDB, resume the active disaster. */
  ctx.restore = async () => {
    const active = (await store.disasters.find({ status: 'active' })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    if (!active) return;
    ctx.runtime.activeDisasterId = active._id;
    ctx.runtime.currentSeverity = active.severity;
    ctx.runtime.mode = active.mode || ctx.runtime.mode;
    ctx.runtime.zones = await store.zones.find({ disasterId: active._id });
  };
  return ctx;
}

module.exports = { createContext };
