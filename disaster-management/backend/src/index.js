'use strict';
require('dotenv').config({ quiet: true });
const { loadConfig } = require('./config');
const { createStore } = require('./store');
const { createServer } = require('./app');

async function main() {
  const config = loadConfig();
  const store = await createStore(config);
  const { httpServer, ctx } = createServer({ config, store });
  await ctx.restore();
  await ctx.auth.seedDemoUsers();
  const sweep = setInterval(() => ctx.people.sweepStale().catch((e) => console.error('[sweep]', e)), config.staleSweepMs);
  httpServer.listen(config.port, () => {
    console.log(`[dms] API + Socket.IO on :${config.port} | store=${store.kind} push=${ctx.push.name} calls=${ctx.calls.name} mode=${ctx.runtime.mode}`);
  });
  const shutdown = async () => {
    clearInterval(sweep);
    await ctx.simulation.stop();
    httpServer.close();
    await store.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => { console.error(err); process.exit(1); });
