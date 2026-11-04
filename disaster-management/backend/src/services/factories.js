'use strict';
/** Domain document factories: the single place defaults are applied. */
const nowIso = () => new Date().toISOString();

function newPerson(fields) {
  return {
    userId: null,
    name: 'Unknown',
    phone: null,
    kind: 'citizen',
    origin: 'app',
    selfStatus: 'unknown',
    verified: false,
    lastLocation: null,
    homeAddress: null, // REFERENCE ONLY, never a current location (requirement 6)
    markerStatus: 'unavailable',
    locationStale: true,
    zoneState: 'clear',
    notes: [],
    ...fields,
  };
}

function newRescueRequest(fields) {
  const at = nowIso();
  return {
    personId: null,
    personName: 'Unknown',
    type: 'sos',
    priority: 'critical',
    status: 'pending',
    location: null,
    suggestedTeamId: null,
    assignedTeamId: null,
    disasterId: null,
    timeline: [{ at, status: 'pending', by: null, note: 'Request created' }],
    ...fields,
  };
}

/** Validates and normalizes a location fix from a client. Returns null if invalid. */
function normalizeFix(fix, defaults = {}) {
  if (!fix || typeof fix !== 'object') return null;
  const lat = Number(fix.lat);
  const lng = Number(fix.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const sources = ['gps', 'network', 'last_known', 'reported', 'simulated'];
  const source = sources.includes(fix.source) ? fix.source : (defaults.source || 'gps');
  const acc = fix.accuracyM == null ? null : Number(fix.accuracyM);
  const ts = fix.timestamp && !Number.isNaN(Date.parse(fix.timestamp)) ? new Date(fix.timestamp).toISOString() : nowIso();
  return { lat, lng, accuracyM: Number.isFinite(acc) ? Math.round(acc) : null, source, timestamp: ts };
}

const OPEN_REQUEST_STATUSES = ['pending', 'accepted', 'en_route', 'on_site'];

module.exports = { newPerson, newRescueRequest, normalizeFix, nowIso, OPEN_REQUEST_STATUSES };
