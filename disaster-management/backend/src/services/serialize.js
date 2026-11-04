'use strict';
/**
 * Store documents to wire payloads. Shapes must match shared/types.ts.
 * Secrets (passwordHash, push tokens) never leave the server.
 */
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k] === undefined ? null : o[k]]));

const person = (p) => ({
  id: p._id,
  ...pick(p, ['userId', 'name', 'phone', 'kind', 'origin', 'selfStatus', 'verified', 'lastLocation', 'homeAddress',
    'markerStatus', 'locationStale', 'zoneState', 'updatedAt']),
});

const zone = (z) => ({ id: z._id, ...pick(z, ['disasterId', 'type', 'name', 'geometry', 'center', 'radiusKm', 'severity']) });

const disaster = (d) => (d ? {
  id: d._id,
  ...pick(d, ['type', 'source', 'mode', 'label', 'epicenter', 'magnitude', 'severity', 'affectedRadiusKm', 'status',
    'startedAt', 'updatedAt']),
  feedSummary: d.feedSummary || [],
} : null);

const request = (r) => ({
  id: r._id,
  ...pick(r, ['personId', 'personName', 'type', 'priority', 'status', 'location', 'suggestedTeamId', 'assignedTeamId',
    'timeline', 'createdAt', 'updatedAt']),
});

const alert = (a) => ({ id: a._id, ...pick(a, ['disasterId', 'severity', 'title', 'body', 'voice', 'createdAt']) });

const user = (u) => ({ id: u._id, ...pick(u, ['name', 'phone', 'role', 'teamName', 'personId']) });

module.exports = { person, zone, disaster, request, alert, user };
