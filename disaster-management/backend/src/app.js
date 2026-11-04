'use strict';
const http = require('node:http');
const express = require('express');
const cors = require('cors');
const { Server } = require('socket.io');
const { createSocketBus } = require('./services/bus');
const { createContext } = require('./services');
const { apiRouter } = require('./routes/api');
const { attachSocket } = require('./socket');
const { createPush } = require('./providers/push');
const { createCalls } = require('./providers/calls');
const { createGeoProvider } = require('./providers/geo');
const { createFeeds } = require('./providers/feeds');

/** Builds the HTTP + Socket.IO server. Providers can be overridden (tests). */
function createServer({ config, store, overrides = {} }) {
  const app = express();
  const httpServer = http.createServer(app);
  const origin = config.corsOrigins.length ? config.corsOrigins : true;
  const io = new Server(httpServer, { cors: { origin } });

  const ctx = createContext({
    config,
    store,
    bus: overrides.bus || createSocketBus(io),
    push: overrides.push || createPush(config),
    calls: overrides.calls || createCalls(config),
    geo: overrides.geo || createGeoProvider(config),
    feeds: overrides.feeds || createFeeds(config),
    timers: overrides.timers,
  });

  app.use(cors({ origin }));
  app.use(express.json({ limit: '256kb' }));
  app.get('/health', (_req, res) => res.json({
    ok: true, store: store.kind, push: ctx.push.name, calls: ctx.calls.name, mode: ctx.runtime.mode,
  }));
  app.use('/api', apiRouter(ctx));
  app.use((req, res) => res.status(404).json({ error: 'not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: err.message || 'internal error' });
  });

  attachSocket(io, ctx);
  return { app, httpServer, io, ctx };
}

module.exports = { createServer };
