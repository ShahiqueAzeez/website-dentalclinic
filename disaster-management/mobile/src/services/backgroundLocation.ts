/**
 * Optional background tracking. Started only if background permission was
 * ALREADY granted (requirement 5: "subject to previously granted
 * permissions"); the app never escalates to background permission silently.
 * Fixes are posted over HTTP because sockets do not survive in background.
 * Needs a development build; in Expo Go this quietly does nothing.
 */
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { api } from '../api';
import { loadApiUrl } from '../config';
import { loadSession } from '../session';
import { toFix } from './location';

const TASK = 'dms-background-location';

if (!TaskManager.isTaskDefined(TASK)) {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
    if (error || !data?.locations?.length) return;
    const session = await loadSession();
    if (!session) return;
    await loadApiUrl();
    const latest = data.locations[data.locations.length - 1];
    try { await api('/api/me/location', { token: session.token, body: { fix: toFix(latest, 'gps') } }); } catch { /* retry next update */ }
  });
}

export async function syncBackgroundTracking(intervalMs: number) {
  try {
    const bg = await Location.getBackgroundPermissionsAsync();
    if (bg.status !== 'granted') return false;
    if (await Location.hasStartedLocationUpdatesAsync(TASK)) await Location.stopLocationUpdatesAsync(TASK);
    await Location.startLocationUpdatesAsync(TASK, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: intervalMs,
      distanceInterval: 0,
      deferredUpdatesInterval: intervalMs,
      showsBackgroundLocationIndicator: true,
      foregroundService: { notificationTitle: 'Emergency location sharing', notificationBody: 'Sharing your location with rescue teams.' },
    });
    return true;
  } catch {
    return false;
  }
}

export async function stopBackgroundTracking() {
  try { if (await Location.hasStartedLocationUpdatesAsync(TASK)) await Location.stopLocationUpdatesAsync(TASK); } catch { /* ignore */ }
}
