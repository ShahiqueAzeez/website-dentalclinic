/**
 * Push notifications. FCM device token is registered with the backend, which
 * sends through firebase-admin. Android is the target platform for the demo
 * (iOS returns an APNs token: see README assumptions). Socket.IO delivers the
 * same alerts while the app is open, so the demo also works in Expo Go.
 */
import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { api } from '../api';

let socketConnected = false;
export const setSocketConnected = (v: boolean) => { socketConnected = v; };

Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    const data = n.request.content.data as Record<string, unknown> | undefined;
    // Remote push while the app is open and the socket is live: the in-app
    // banner + voice already cover it, so don't show a duplicate.
    const remoteDuplicate = !data?.local && socketConnected;
    return { shouldShowBanner: !remoteDuplicate, shouldShowList: true, shouldPlaySound: !remoteDuplicate, shouldSetBadge: false };
  },
});

export async function registerForPush(authToken: string): Promise<string | null> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('alerts', {
      name: 'Disaster alerts', importance: Notifications.AndroidImportance.MAX, vibrationPattern: [0, 400, 200, 400], sound: 'default',
    });
  }
  const { status } = await Notifications.requestPermissionsAsync();
  if (status !== 'granted' || !Device.isDevice) return null;
  try {
    const t = await Notifications.getDevicePushTokenAsync();
    await api('/api/me/push-token', { token: authToken, body: { token: String(t.data), platform: t.type } });
    return String(t.data);
  } catch (err) {
    console.warn('FCM token unavailable (Expo Go or missing google-services.json):', (err as Error).message);
    return null;
  }
}

export async function notifyLocal(title: string, body: string) {
  await Notifications.scheduleNotificationAsync({ content: { title, body, data: { local: true }, sound: 'default' }, trigger: null });
}
