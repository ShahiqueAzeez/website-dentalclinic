'use strict';
const { loadConfig } = require('../src/config');
const { createMemoryStore } = require('../src/store/memoryStore');
const { createContext } = require('../src/services');
const { createRecordingBus } = require('../src/services/bus');
const { createLogPush } = require('../src/providers/push');
const { createLogCalls } = require('../src/providers/calls');

const fakeFeeds = (strongest = null) => ({
  async collect() {
    return [
      { category: 'weather', provider: 'fake', available: true, summary: '25°C', data: {} },
      { category: 'seismic', provider: 'fake', available: !!strongest, summary: strongest ? 'quake' : 'none', data: { strongest } },
    ];
  },
});

function testConfig(env = {}) {
  return loadConfig({
    JWT_SECRET: 'test-secret', DEMO_PASSWORD: 'demo1234', SIM_TIME_SCALE: '0.002', SIM_TICK_MS: '5',
    EMERGENCY_CALL_NUMBERS: '+911111111111,+912222222222,+913333333333', ...env,
  });
}

async function makeCtx(env = {}) {
  const config = testConfig(env);
  const store = createMemoryStore();
  const bus = createRecordingBus();
  const ctx = createContext({
    config, store, bus, push: createLogPush(), calls: createLogCalls(), geo: null, feeds: fakeFeeds(),
  });
  return ctx;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { makeCtx, testConfig, fakeFeeds, sleep };
