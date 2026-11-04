/**
 * Location acquisition with explicit labelling (requirement 6).
 * Chain: precise fix -> coarse network fix -> OS last-known fix -> null.
 * Each fix carries its source, accuracy and the time it was actually taken,
 * so the dashboard can show "last known, ±1.2 km, 14 min ago" honestly.
 * The registered home address is never substituted for a fix.
 */
import * as Location from 'expo-location';
import type { LocationFix } from '../../../shared/types';

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}

export function toFix(p: Location.LocationObject, source: LocationFix['source']): LocationFix {
  const acc = p.coords.accuracy ?? null;
  // A "high accuracy" request can still be answered from Wi-Fi/cell when GPS
  // has no signal; label anything worse than 100 m as a network fix.
  const label = source === 'gps' && acc != null && acc > 100 ? 'network' : source;
  return { lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: acc == null ? null : Math.round(acc), source: label, timestamp: new Date(p.timestamp).toISOString() };
}

export async function hasLocationPermission() {
  const { status } = await Location.getForegroundPermissionsAsync();
  return status === 'granted';
}

export async function requestLocationPermission() {
  const { status } = await Location.requestForegroundPermissionsAsync();
  return status === 'granted';
}

export async function getBestFix(): Promise<LocationFix | null> {
  if (!(await hasLocationPermission())) return null;
  const servicesOn = await Location.hasServicesEnabledAsync().catch(() => false);
  if (servicesOn) {
    try { return toFix(await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), 15000), 'gps'); } catch { /* fall through */ }
    try { return toFix(await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }), 8000), 'network'); } catch { /* fall through */ }
  }
  try {
    const last = await Location.getLastKnownPositionAsync();
    if (last) return toFix(last, 'last_known');
  } catch { /* ignore */ }
  return null;
}

/**
 * Interval tracker: samples on the server-provided interval (severity-based),
 * not continuously, to protect battery (requirement 5/6).
 */
export class IntervalTracker {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private intervalMs = 10 * 60 * 1000;
  private running = false;

  constructor(private send: (fix: LocationFix | null) => Promise<void>) {}

  start(intervalMs: number) {
    this.intervalMs = intervalMs;
    if (this.running) return;
    this.running = true;
    void this.tick();
  }

  setInterval(intervalMs: number) {
    if (intervalMs === this.intervalMs) return;
    const sooner = intervalMs < this.intervalMs;
    this.intervalMs = intervalMs;
    if (this.running && sooner) { this.clear(); void this.tick(); } // severity rose: sample now
  }

  async sampleNow() { if (this.running) { this.clear(); await this.tick(); } }

  stop() { this.running = false; this.clear(); }

  get interval() { return this.intervalMs; }

  private clear() { if (this.timer) clearTimeout(this.timer); this.timer = null; }

  private async tick() {
    try { await this.send(await getBestFix()); } catch { /* next tick retries */ }
    if (this.running) this.timer = setTimeout(() => void this.tick(), this.intervalMs);
  }
}
