import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Role } from '../../shared/types';

export interface Session { token: string; user: { id: string; name: string; role: Role; phone: string; personId: string | null } }
const KEY = 'dms.session';

export async function loadSession(): Promise<Session | null> {
  try { return JSON.parse((await AsyncStorage.getItem(KEY)) || 'null'); } catch { return null; }
}
export async function saveSession(s: Session | null) {
  try { if (s) await AsyncStorage.setItem(KEY, JSON.stringify(s)); else await AsyncStorage.removeItem(KEY); } catch { /* ignore */ }
}
