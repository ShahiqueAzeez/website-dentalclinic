'use strict';
/**
 * Event bus: the only place the server emits Socket.IO events. Services call
 * bus.toAll / toStaff / toUser with an event name from shared/events.json.
 *
 * Rooms: every authenticated socket joins `authed`, `role:<role>` and
 * `user:<userId>`. "Staff" = authority + rescue (they see everyone's
 * location); citizens only receive their own person/request updates.
 */
function createSocketBus(io) {
  return {
    toAll: (event, payload) => io.to('authed').emit(event, payload),
    toStaff: (event, payload) => io.to(['role:authority', 'role:rescue']).emit(event, payload),
    toRole: (role, event, payload) => io.to(`role:${role}`).emit(event, payload),
    toUser: (userId, event, payload) => { if (userId) io.to(`user:${userId}`).emit(event, payload); },
  };
}

/** Test double that records emissions in order. */
function createRecordingBus() {
  const events = [];
  const rec = (target) => (...args) => {
    const [a, b, c] = args;
    if (target === 'user' || target === 'role') events.push({ target, to: a, event: b, payload: c });
    else events.push({ target, event: a, payload: b });
  };
  return { events, toAll: rec('all'), toStaff: rec('staff'), toRole: rec('role'), toUser: rec('user') };
}

module.exports = { createSocketBus, createRecordingBus };
