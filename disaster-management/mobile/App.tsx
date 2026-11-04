import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { loadApiUrl } from './src/config';
import { loadSession, saveSession, type Session } from './src/session';
import { LoginScreen } from './src/screens/LoginScreen';
import { CitizenScreen } from './src/screens/CitizenScreen';
import { RescueScreen } from './src/screens/RescueScreen';
import { AuthorityScreen } from './src/screens/AuthorityScreen';
import { stopBackgroundTracking } from './src/services/backgroundLocation';
import { colors } from './src/components/ui';

/** One app, three role-based interfaces chosen by the signed-in account's role. */
export default function App() {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    (async () => {
      await loadApiUrl();
      setSession(await loadSession());
      setReady(true);
    })();
  }, []);

  const login = (s: Session) => { void saveSession(s); setSession(s); };
  const logout = () => { void saveSession(null); void stopBackgroundTracking(); setSession(null); };

  let body;
  if (!ready) body = <ActivityIndicator style={{ marginTop: 120 }} color={colors.text} />;
  else if (!session) body = <LoginScreen onLogin={login} />;
  else if (session.user.role === 'citizen') body = <CitizenScreen session={session} onLogout={logout} />;
  else if (session.user.role === 'rescue') body = <RescueScreen session={session} onLogout={logout} />;
  else body = <AuthorityScreen session={session} onLogout={logout} />;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style="light" />
      {body}
    </View>
  );
}
