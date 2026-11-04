/**
 * Pure reducer applying server -> client Socket.IO events to a StateSnapshot.
 * Used by BOTH the dashboard and the mobile app so they interpret events
 * identically. No DOM / React Native APIs here.
 */
import type { StateSnapshot, EventPayloads, Person, RescueRequest } from './types';
import events from './events.json';

const E = events.serverToClient;

export type ServerEvent = keyof EventPayloads;

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  if (i === -1) return [item, ...list];
  const next = list.slice();
  next[i] = item;
  return next;
}

export function emptyState(): StateSnapshot {
  return {
    mode: 'simulation', disaster: null, zones: [], people: [], requests: [], alerts: [],
    tracking: { severity: 'Normal', intervalMs: 10 * 60 * 1000 },
  };
}

export function applyServerEvent(state: StateSnapshot, event: string, payload: unknown): StateSnapshot {
  switch (event) {
    case E.STATE_SNAPSHOT: return payload as StateSnapshot;
    case E.MODE_CHANGED: return { ...state, mode: (payload as EventPayloads['mode:changed']).mode };
    case E.DISASTER_UPDATED: return { ...state, disaster: payload as EventPayloads['disaster:updated'] };
    case E.ZONES_UPDATED: return { ...state, zones: payload as EventPayloads['zones:updated'] };
    case E.PERSON_UPDATED: return { ...state, people: upsert<Person>(state.people, payload as Person) };
    case E.RESCUE_CREATED:
    case E.RESCUE_UPDATED: return { ...state, requests: upsert<RescueRequest>(state.requests, payload as RescueRequest) };
    case E.ALERT_NEW: return { ...state, alerts: [payload as EventPayloads['alert:new'], ...state.alerts].slice(0, 20) };
    case E.TRACKING_INTERVAL: return { ...state, tracking: payload as EventPayloads['tracking:interval'] };
    default: return state;
  }
}

/** Event names the reducer understands (subscribe to all of these). */
export const REDUCED_EVENTS: string[] = [
  E.STATE_SNAPSHOT, E.MODE_CHANGED, E.DISASTER_UPDATED, E.ZONES_UPDATED, E.PERSON_UPDATED,
  E.RESCUE_CREATED, E.RESCUE_UPDATED, E.ALERT_NEW, E.TRACKING_INTERVAL,
];

const OPEN = ['pending', 'accepted', 'en_route', 'on_site'];
export const isOpenRequest = (r: RescueRequest) => OPEN.includes(r.status);

/** Haversine distance in km (clients use it for distance-to-target). */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never';
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}
