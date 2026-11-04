'use strict';
/**
 * All configuration comes from environment variables (see ../.env.example).
 * No secret has a hard-coded production value.
 */
const crypto = require('node:crypto');

function bool(v, dflt) {
  if (v === undefined || v === '') return dflt;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
}
function num(v, dflt) {
  const n = Number(v);
  return v === undefined || v === '' || Number.isNaN(n) ? dflt : n;
}
function list(v) {
  return (v || '').split(',').map((s) => s.trim()).filter(Boolean);
}
function parseServiceAccount(raw) {
  if (!raw) return null;
  try {
    const text = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    return JSON.parse(text);
  } catch (err) {
    console.warn('[config] FIREBASE_SERVICE_ACCOUNT_JSON could not be parsed; push falls back to log provider');
    return null;
  }
}

function loadConfig(env = process.env) {
  const isProd = env.NODE_ENV === 'production';
  let jwtSecret = env.JWT_SECRET;
  if (!jwtSecret) {
    if (isProd) throw new Error('JWT_SECRET is required when NODE_ENV=production');
    jwtSecret = crypto.randomBytes(32).toString('hex');
    console.warn('[config] JWT_SECRET not set: using a random per-process secret (tokens reset on restart)');
  }
  return {
    isProd,
    port: num(env.PORT, 4000),
    mongoUri: env.MONGODB_URI || '',
    jwtSecret,
    jwtExpiresIn: env.JWT_EXPIRES_IN || '7d',
    corsOrigins: list(env.CORS_ORIGINS),

    // Free, keyless map services (OpenStreetMap ecosystem). Both public
    // servers are for light/demo use: self-host or switch URL for production.
    geocoderUrl: (env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org').replace(/\/$/, ''),
    // Nominatim's usage policy requires an identifying User-Agent (no personal data needed).
    geocoderUserAgent: env.GEOCODER_USER_AGENT || 'dms-hackathon-poc/0.1',
    routerUrl: (env.OSRM_URL || 'https://router.project-osrm.org').replace(/\/$/, ''),
    firebaseServiceAccount: parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT_JSON),

    callProvider: (env.CALL_PROVIDER || 'exotel').toLowerCase(),
    emergencyNumbers: list(env.EMERGENCY_CALL_NUMBERS).slice(0, 3),
    twilio: {
      accountSid: env.TWILIO_ACCOUNT_SID || '',
      authToken: env.TWILIO_AUTH_TOKEN || '',
      from: env.TWILIO_FROM_NUMBER || '',
    },
    exotel: {
      sid: env.EXOTEL_SID || '',
      apiKey: env.EXOTEL_API_KEY || '',
      apiToken: env.EXOTEL_API_TOKEN || '',
      subdomain: env.EXOTEL_SUBDOMAIN || 'api.exotel.com',
      callerId: env.EXOTEL_CALLER_ID || '',
      flowUrl: env.EXOTEL_FLOW_URL || '',
      // Optional shared secret for the public greeting URL Exotel's flow fetches.
      webhookToken: env.EXOTEL_WEBHOOK_TOKEN || '',
    },

    sim: {
      // 1 = the progression timestamps (00:10, 00:20 ...) are read as seconds.
      // 60 = read them as minutes. ASSUMPTION: the brief's "00:10" is mm:ss.
      timeScale: num(env.SIM_TIME_SCALE, 1),
      peopleCount: num(env.SIM_PEOPLE_COUNT, 6),
      tickMs: num(env.SIM_TICK_MS, 3000),
      seed: num(env.SIM_SEED, 42),
    },
    // Divides the 2/5/10-minute tracking intervals. Live mode uses the real
    // intervals (scale 1); simulation compresses them so a demo is watchable.
    trackingTimeScale: {
      live: num(env.TRACKING_TIME_SCALE, 1),
      simulation: num(env.SIM_TRACKING_TIME_SCALE, 12),
    },
    notifyAllInSimulation: bool(env.NOTIFY_ALL_IN_SIMULATION, true),
    dangerWarningBufferKm: num(env.DANGER_WARNING_BUFFER_KM, 5),
    feedTimeoutMs: num(env.FEED_TIMEOUT_MS, 6000),
    liveQuakeSearchRadiusKm: num(env.LIVE_QUAKE_RADIUS_KM, 500),

    defaultMode: env.DEFAULT_MODE === 'live' ? 'live' : 'simulation',
    seedDemoUsers: bool(env.SEED_DEMO_USERS, !isProd),
    demoPassword: env.DEMO_PASSWORD || (isProd ? '' : 'demo1234'),
    staleSweepMs: num(env.STALE_SWEEP_MS, 10000),
  };
}

module.exports = { loadConfig };
