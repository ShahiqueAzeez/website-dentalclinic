'use strict';
/**
 * Map colour classification (requirement 7). Precedence, highest first:
 *  1. rescue_team  -> Blue (Grey if its location is outdated)
 *  2. rescue_required -> Red: open SOS / help / missing-person request, even
 *     with a stale location (the marker then shows the last known position)
 *  3. unavailable  -> Grey: no location, or older than the stale threshold
 *  4. safe         -> Green: rescued, rescue-team verified safe, or self-
 *     reported safe while not inside a danger zone
 *  5. in_danger    -> Orange: inside or approaching a danger zone
 *  6. safe         -> Green: fresh location outside every danger zone.
 *     ASSUMPTION: the brief defines green as "verified safe"; a fresh fix
 *     outside the affected area is treated as safe-by-location.
 */
function isStale(fix, staleAfterMs, now = Date.now()) {
  if (!fix) return true;
  return now - Date.parse(fix.timestamp) > staleAfterMs;
}

function computeMarkerStatus(person, { hasOpenRequest, staleAfterMs, now = Date.now() }) {
  const stale = isStale(person.lastLocation, staleAfterMs, now);
  if (person.kind === 'rescue_team') return { markerStatus: stale ? 'unavailable' : 'rescue_team', locationStale: stale };
  if (hasOpenRequest || person.selfStatus === 'sos' || person.selfStatus === 'need_help') {
    return { markerStatus: 'rescue_required', locationStale: stale };
  }
  if (stale) return { markerStatus: 'unavailable', locationStale: stale };
  if (person.selfStatus === 'rescued' || (person.verified && person.selfStatus === 'safe')) {
    return { markerStatus: 'safe', locationStale: stale };
  }
  if (person.selfStatus === 'safe' && person.zoneState !== 'inside_danger') return { markerStatus: 'safe', locationStale: stale };
  if (person.zoneState === 'inside_danger' || person.zoneState === 'approaching_danger') {
    return { markerStatus: 'in_danger', locationStale: stale };
  }
  return { markerStatus: 'safe', locationStale: stale };
}

/** Outdated after 2.5 missed tracking intervals, never less than 60 s. */
function staleAfterMsForInterval(intervalMs) {
  return Math.max(60000, Math.round(intervalMs * 2.5));
}

module.exports = { computeMarkerStatus, isStale, staleAfterMsForInterval };
