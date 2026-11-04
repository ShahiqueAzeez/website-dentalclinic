'use strict';
/**
 * Voice-call provider interface: { name, call(to, {en, ta}) -> {ref} }.
 * CALL_PROVIDER = twilio | exotel | log. Twilio speaks the English and Tamil
 * script via TwiML <Say>. Exotel plays the flow configured at EXOTEL_FLOW_URL
 * (ASSUMPTION: the spoken message is set up in the Exotel flow / App Bazaar).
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
    async call(to) {
      const body = new URLSearchParams({ From: to, CallerId: callerId, Url: flowUrl, CallType: 'trans' });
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
    console.error(`[calls] ${err.message}; using log provider`);
  }
  return createLogCalls();
}

module.exports = { createCalls, createLogCalls };
