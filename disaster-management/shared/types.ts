/**
 * Shared Socket.IO + REST payload contract.
 *
 * Event NAMES come from ./events.json; this file defines the PAYLOAD for each
 * name. The backend (plain JS) produces exactly these shapes via
 * backend/src/services/serialize.js. Keep the two in step: change a shape here
 * and in serialize.js in the same commit.
 */

export type Role = 'authority' | 'rescue' | 'citizen';
export type Mode = 'live' | 'simulation';
export type SeverityLevel = 'Normal' | 'Mild' | 'Moderate' | 'High' | 'Severe';
export type MarkerStatus = 'rescue_required' | 'in_danger' | 'safe' | 'rescue_team' | 'unavailable';

/** Where a coordinate came from. `reference_address` is never used as a current position. */
export type LocationSource =
  | 'gps'            // fresh fix from the device GPS
  | 'network'        // coarse fix (Wi-Fi / cell) obtained independently of GPS
  | 'last_known'     // OS cached fix, GPS currently off or timed out
  | 'reported'       // community / family report or rescue-team verification
  | 'simulated';     // simulation engine movement

export interface GeoPoint { lat: number; lng: number }

export interface LocationFix extends GeoPoint {
  accuracyM: number | null;
  source: LocationSource;
  /** ISO time the fix was taken (not when it reached the server). */
  timestamp: string;
}

export interface Person {
  id: string;
  userId: string | null;
  name: string;
  phone: string | null;
  kind: 'citizen' | 'rescue_team';
  /** app = registered device, family_report / community_report = non-app user, simulated = sim engine. */
  origin: 'app' | 'family_report' | 'community_report' | 'simulated';
  selfStatus: 'unknown' | 'safe' | 'need_help' | 'sos' | 'rescued';
  verified: boolean;
  lastLocation: LocationFix | null;
  /** Registered home address: REFERENCE ONLY, never proof of current location. */
  homeAddress: { text: string; lat: number | null; lng: number | null } | null;
  markerStatus: MarkerStatus;
  /** True when lastLocation is older than the stale threshold for the current interval. */
  locationStale: boolean;
  zoneState: 'inside_danger' | 'approaching_danger' | 'clear';
  updatedAt: string;
}

export interface Zone {
  id: string;
  disasterId: string;
  type: 'danger' | 'safe';
  name: string;
  /** GeoJSON Polygon, coordinates in [lng, lat] order. */
  geometry: { type: 'Polygon'; coordinates: number[][][] };
  center: GeoPoint;
  radiusKm: number;
  severity: SeverityLevel | null;
}

export interface Disaster {
  id: string;
  type: 'earthquake' | 'flood' | 'cyclone' | 'other';
  source: 'live' | 'simulated' | 'simulated_fallback';
  mode: Mode;
  label: string;
  epicenter: GeoPoint;
  magnitude: number;
  severity: SeverityLevel;
  affectedRadiusKm: number;
  status: 'active' | 'ended';
  startedAt: string;
  updatedAt: string;
  feedSummary: FeedReading[];
}

export interface FeedReading {
  /** weather | geospatial | satellite | hydrological | seismic | geological | oceanographic | sachet */
  category: string;
  provider: string;
  available: boolean;
  summary: string;
  data?: unknown;
}

export type RescueStatus = 'pending' | 'accepted' | 'en_route' | 'on_site' | 'rescued' | 'cancelled';

export interface RescueRequest {
  id: string;
  personId: string;
  personName: string;
  type: 'sos' | 'need_help' | 'missing_person';
  priority: 'critical' | 'high' | 'normal';
  status: RescueStatus;
  /** Location snapshot at creation; live position is on the Person. */
  location: LocationFix | null;
  suggestedTeamId: string | null;
  assignedTeamId: string | null;
  timeline: { at: string; status: RescueStatus; by: string | null; note: string | null }[];
  createdAt: string;
  updatedAt: string;
}

export interface Alert {
  id: string;
  disasterId: string | null;
  severity: SeverityLevel;
  title: string;
  body: string;
  voice: { en: string; ta: string };
  createdAt: string;
}

export interface StateSnapshot {
  mode: Mode;
  disaster: Disaster | null;
  zones: Zone[];
  people: Person[];
  requests: RescueRequest[];
  alerts: Alert[];
  tracking: TrackingInterval;
}

export interface TrackingInterval { severity: SeverityLevel; intervalMs: number }

export interface ZoneWarning {
  personId: string;
  zoneId: string;
  /** safe_zone_notice: the person is inside a safe zone and a danger zone is nearby. */
  kind: 'inside_danger' | 'approaching_danger' | 'safe_zone_notice';
  distanceKm: number;
  nearestSafeZone: { id: string; name: string; distanceKm: number; center: GeoPoint } | null;
  message: { en: string; ta: string };
}

/** Payload per event name (see events.json). */
export interface EventPayloads {
  // client -> server (all use a Socket.IO ack: (res: Ack<T>) => void)
  'location:update': { fix: LocationFix };
  'citizen:status': { status: 'safe' | 'need_help' | 'sos'; fix?: LocationFix };
  'rescue:accept': { requestId: string };
  'rescue:progress': { requestId: string; status: Exclude<RescueStatus, 'pending' | 'accepted'>; note?: string };
  // server -> client
  'state:snapshot': StateSnapshot;
  'mode:changed': { mode: Mode };
  'disaster:updated': Disaster | null;
  'zones:updated': Zone[];
  'person:updated': Person;
  'rescue:created': RescueRequest;
  'rescue:updated': RescueRequest;
  'alert:new': Alert;
  'tracking:interval': TrackingInterval;
  'zone:warning': ZoneWarning;
  /** Bulk change (e.g. simulation reset): re-fetch GET /api/state. */
  'state:refresh': Record<string, never>;
  'calls:placed': { results: { to: string; ok: boolean; provider: string; error?: string }[] };
}

export type Ack<T = unknown> = { ok: true; data: T } | { ok: false; error: string };
