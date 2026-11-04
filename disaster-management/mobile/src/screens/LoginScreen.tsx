import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { api } from '../api';
import { getApiUrl, loadApiUrl, setApiUrl } from '../config';
import type { Session } from '../session';
import { Button, Card, Muted, Title, colors, s } from '../components/ui';

/** Quick-fill accounts seeded by the backend (SEED_DEMO_USERS). */
const DEMO = [
  { label: 'Phone 1 · Authority', phone: '+919000000001' },
  { label: 'Phone 2 · Rescue Team', phone: '+919000000002' },
  { label: 'Phone 3 · Citizen', phone: '+919000000003' },
];

export function LoginScreen({ onLogin }: { onLogin: (s: Session) => void }) {
  const [server, setServer] = useState(getApiUrl());
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { loadApiUrl().then(setServer); }, []);

  async function submit() {
    setBusy(true); setError('');
    try {
      await setApiUrl(server);
      onLogin(await api<Session>('/api/auth/login', { body: { phone: phone.trim(), password } }));
    } catch (e) {
      setError(`${(e as Error).message}. Is ${server} reachable from this phone?`);
    } finally { setBusy(false); }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 70 }} keyboardShouldPersistTaps="handled">
        <Text style={{ color: colors.text, fontSize: 26, fontWeight: '800' }}>Disaster Response</Text>
        <Muted>One app, three roles. Your role is set by your account.</Muted>
        <View style={{ height: 20 }} />
        <Card>
          <Title>Sign in</Title>
          <Text style={s.muted}>Server</Text>
          <TextInput style={[s.input, { marginBottom: 10 }]} value={server} onChangeText={setServer} autoCapitalize="none" keyboardType="url" />
          <Text style={s.muted}>Phone</Text>
          <TextInput style={[s.input, { marginBottom: 10 }]} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+91…" placeholderTextColor={colors.muted} />
          <Text style={s.muted}>Password</Text>
          <TextInput style={[s.input, { marginBottom: 14 }]} value={password} onChangeText={setPassword} secureTextEntry />
          {error ? <Text style={{ color: '#fca5a5', marginBottom: 10 }}>{error}</Text> : null}
          <Button label="Sign in" onPress={submit} busy={busy} disabled={!phone || !password} />
        </Card>
        <Card>
          <Title>Demo accounts</Title>
          {DEMO.map((d) => (
            <Button key={d.phone} label={d.label} color={colors.border} style={{ marginBottom: 8 }} onPress={() => setPhone(d.phone)} />
          ))}
          <Muted>Tap a role to fill its phone, then enter the demo password.</Muted>
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
