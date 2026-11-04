'use strict';
/** Voice calls to the three designated numbers (requirement 9). */
const EVENTS = require('../../../shared/events.json').serverToClient;
const T = require('./alertTemplates');

class CallService {
  constructor(ctx) { this.ctx = ctx; }

  /** The text a call speaks; also served to Exotel's flow via GET /api/exotel/greeting. */
  async currentScript() {
    const d = await this.ctx.pipeline.activeDisaster();
    return T.callScript({ label: d?.label || 'Emergency', severity: d?.severity || 'Normal', magnitude: d?.magnitude || 0 });
  }

  async callDesignatedNumbers() {
    const { config, calls, bus, pipeline } = this.ctx;
    const numbers = config.emergencyNumbers;
    if (!numbers.length) throw Object.assign(new Error('EMERGENCY_CALL_NUMBERS is not configured'), { status: 400 });
    const d = await pipeline.activeDisaster();
    const script = await this.currentScript();
    const meta = { customField: d ? `${d.label} M${d.magnitude} ${d.severity}` : 'Emergency alert' };
    const results = await Promise.all(numbers.map(async (to) => {
      try {
        const r = await calls.call(to, script, meta);
        return { to, ok: true, provider: calls.name, ref: r?.ref || null };
      } catch (err) {
        return { to, ok: false, provider: calls.name, error: err.message };
      }
    }));
    bus.toStaff(EVENTS.CALLS_PLACED, { results });
    return results;
  }
}

module.exports = { CallService };
