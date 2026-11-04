'use strict';
/** Push-notification fan-out (FCM via providers/push.js). */
const { haversineKm } = require('./geo');

class Notifier {
  constructor(ctx) { this.ctx = ctx; }

  async pushToUsers(users, message) {
    const tokens = [...new Set(users.flatMap((u) => (u.pushTokens || []).map((t) => t.token)).filter(Boolean))];
    if (!tokens.length) return { sent: 0, failed: 0 };
    try {
      return await this.ctx.push.send(tokens, message);
    } catch (err) {
      console.error('[notifier] push failed:', err.message);
      return { sent: 0, failed: tokens.length };
    }
  }

  async pushToRole(role, message) {
    return this.pushToUsers(await this.ctx.store.users.find({ role }), message);
  }

  async pushToUserId(userId, message) {
    const u = userId && await this.ctx.store.users.get(userId);
    return u ? this.pushToUsers([u], message) : { sent: 0, failed: 0 };
  }

  /**
   * Who receives a disaster alert. Authority and rescue always. Citizens: in
   * Live mode, those whose last location is within the affected radius plus
   * the warning buffer, or whose location is unknown (we cannot rule them
   * out). In Simulation mode with NOTIFY_ALL_IN_SIMULATION every registered
   * user is notified, so a demo works wherever the phones physically are.
   */
  async alertAudience(disaster) {
    const { store, config, runtime } = this.ctx;
    const users = await store.users.find({});
    if (runtime.mode === 'simulation' && config.notifyAllInSimulation) return users;
    if (!disaster) return users;
    const reach = disaster.affectedRadiusKm + config.dangerWarningBufferKm;
    const people = new Map((await store.people.find({ origin: 'app' })).map((p) => [p.userId, p]));
    return users.filter((u) => {
      if (u.role !== 'citizen') return true;
      const loc = people.get(u._id)?.lastLocation;
      return !loc || haversineKm(loc, disaster.epicenter) <= reach;
    });
  }

  async pushAlert(alertDoc, disaster) {
    const users = await this.alertAudience(disaster);
    return this.pushToUsers(users, {
      title: alertDoc.title,
      body: alertDoc.body,
      data: {
        type: 'alert', alertId: alertDoc._id, severity: alertDoc.severity, voiceEn: alertDoc.voice.en, voiceTa: alertDoc.voice.ta,
      },
    });
  }
}

module.exports = { Notifier };
