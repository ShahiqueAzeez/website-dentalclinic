import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

const KEY = 'dms.apiUrl';
const fallback = (Constants.expoConfig?.extra?.apiUrl as string | undefined) || 'http://192.168.1.10:4000';
let current = fallback;

/** The backend URL can be changed on the login screen (useful at a venue). */
export async function loadApiUrl() {
  try { current = (await AsyncStorage.getItem(KEY)) || fallback; } catch { current = fallback; }
  return current;
}
export async function setApiUrl(url: string) {
  current = url.trim().replace(/\/$/, '');
  try { await AsyncStorage.setItem(KEY, current); } catch { /* ignore */ }
}
export const getApiUrl = () => current;
