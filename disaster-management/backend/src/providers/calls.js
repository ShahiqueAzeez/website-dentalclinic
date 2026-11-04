'use strict';
/**
 * Voice-call provider interface: { name, call(to, {en, ta}, meta) -> {ref} }.
 * CALL_PROVIDER = exotel (default) | twilio | log.
 *
 * Exotel connects each designated number to the call flow at EXOTEL_FLOW_URL.
 * Put a Greeting applet in that flow set to read dynamic text from
 * <backend>/api/exotel/greeting so the call speaks the live alert (see
 * README). If Exotel credentials are missing the log provider is used, so the
 * demo never blocks. Twilio is kept only as an optional alternative.
 */
const { fetchJson } = require('./http');

const xml = (s) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

function createTwilio({ accountSid, authToken, from }) {
  if (!accountSid || !authToken || !from) throw new Error('TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER are required');
  return {
    name: 'twilio',
    async call(to, script) {
      const twiml = `<Response><Say language="en-IN">${xml(script.en)}</Say><Pause length="1"/>`
        + `<Say voice="Google.ta-IN-Standard-A" language="ta-IN">${xml(script.ta)}</Say></Response>`;
      const body = new URLSearchParams({ To: to, From: from, Twiml: twiml });
      const r = await fetchJson(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls.json`, {
        method: 'POST',
        headers: { Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        timeoutMs: 10000,
      });
      return { ref: r.sid };
    },
  };
}

function createExotel({ sid, apiKey, apiToken, subdomain, callerId, flowUrl }) {
  if (!sid || !apiKey || !apiToken || !callerId || !flowUrl) throw new Error('EXOTEL_SID, EXOTEL_API_KEY, EXOTEL_API_TOKEN, EXOTEL_CALLER_ID and EXOTEL_FLOW_URL are required');
  return {
    name: 'exotel',
    async call(to, _script, meta = {}) {
      const body = new URLSearchParams({ From: to, CallerId: callerId, Url: flowUrl, CallType: 'trans' });
      // CustomField is passed through to the flow and to the greeting URL.
      if (meta.customField) body.set('CustomField', String(meta.customField).slice(0, 250));
      const r = await fetchJson(`https://${subdomain}/v1/Accounts/${sid}/Calls/connect.json`, {
        method: 'POST',
        headers: { Authorization: `Basic ${Buffer.from(`${apiKey}:${apiToken}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        timeoutMs: 10000,
      });
      return { ref: r?.Call?.Sid || null };
    },
  };
}

function createLogCalls() {
  return {
    name: 'log',
    placed: [],
    async call(to, script) { this.placed.push({ to, script }); console.log(`[calls:log] would call ${to}: ${script.en}`); return { ref: `log-${Date.now()}` }; },
  };
}

function createCalls(config) {
  try {
    if (config.callProvider === 'twilio') return createTwilio(config.twilio);
    if (config.callProvider === 'exotel') return createExotel(config.exotel);
  } catch (err) {
    console.warn(`[calls] ${err.message}; using log provider (calls are printed, not placed)`);
  }
  return createLogCalls();
}

module.exports = { createCalls, createLogCalls };
