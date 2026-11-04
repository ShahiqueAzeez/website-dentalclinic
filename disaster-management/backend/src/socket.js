'use strict';
/** Socket.IO handlers. Event names: shared/events.json; payloads: shared/types.ts. */
const EVENTS = require('../../shared/events.json');
const S = require('./services/serialize');

const C = EVENTS.clientToServer;

function attachSocket(io, ctx) {
  io.use(async (socket, next) => {
    try {
      socket.data.user = await ctx.auth.verify(socket.handshake.auth?.token);
      next();
    } catch (err) {
      next(new Error(err.message || 'unauthorized'));
    }
  });

  io.on('connection', async (socket) => {
    const user = socket.data.user;
    socket.join(['authed', `role:${user.role}`, `user:${user._id}`]);

    const handle = (event, fn) => socket.on(event, async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        reply({ ok: true, data: await fn(payload || {}) });
      } catch (err) {
        reply({ ok: false, error: err.message });
      }
    });

    handle(C.LOCATION_UPDATE, async ({ fix }) => {
      if (!user.personId) throw new Error('no person record');
      const { person } = await ctx.people.recordLocation(user.personId, fix);
      return { person: S.person(person), tracking: ctx.pipeline.currentTracking() };
    });
    handle(C.CITIZEN_STATUS, ({ status, fix }) => {
      if (user.role !== 'citizen') throw new Error('citizen account required');
      return ctx.rescue.handleCitizenStatus(user, status, fix);
    });
    handle(C.RESCUE_ACCEPT, ({ requestId }) => ctx.rescue.accept(requestId, user));
    handle(C.RESCUE_PROGRESS, ({ requestId, status, note }) => ctx.rescue.progress(requestId, status, note, user));

    socket.emit(EVENTS.serverToClient.STATE_SNAPSHOT, await ctx.pipeline.snapshotFor(user));
  });
}

module.exports = { attachSocket };
