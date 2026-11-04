/** Phone 1 option: a compact authority console (the laptop dashboard is the full version). */
import { useCallback, useState } from 'react';
import { Alert as RNAlert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import markers from '../../../shared/markers.json';
import { isOpenRequest, timeAgo } from '../../../shared/stateReducer';
import type { Alert, FeedReading, MarkerStatus } from '../../../shared/types';
import { api } from '../api';
import { useLiveState } from '../useLiveState';
import type { Session } from '../session';
import { speakAlert } from '../services/speech';
import { LiveMap } from '../components/LiveMap';
import { Banner, Button, Card, Muted, Pill, Title, colors, s } from '../components/ui';

const M = markers as unknown as Record<MarkerStatus, { color: string; label: string }>;
interface Place { label: string; lat: number; lng: number }

export function AuthorityScreen({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const [query, setQuery] = useState('Japan');
  const [place, setPlace] = useState<Place | null>(null);
  const [readings, setReadings] = useState<FeedReading[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [banner, setBanner] = useState<Alert | null>(null);
  const [fitKey, setFitKey] = useState('init');

  const onAlert = useCallback((a: Alert) => { setBanner(a); void speakAlert(a.voice, 'both'); }, []);
  const { state, connected } = useLiveState(session.token, { onAlert, onUnauthorized: onLogout });

  async function act<T>(key: string, fn: () => Promise<T>) {
    setBusy(key);
    try { return await fn(); } catch (e) { RNAlert.alert('Failed', (e as Error).message); return undefined; } finally { setBusy(null); }
  }
  const post = (path: string, body: unknown = {}) => api(path, { token: session.token, body });

  const find = () => act('find', async () => {
    const p = await api<Place>(`/api/geo/geocode?q=${encodeURIComponent(query)}`, { token: session.token });
    setPlace(p); setFitKey(`place-${p.lat}`);
    setReadings((await api<{ readings: FeedReading[] }>(`/api/geo/info?lat=${p.lat}&lng=${p.lng}`, { token: session.token })).readings);
  });
  const counts = (Object.keys(M) as MarkerStatus[]).map((k) => ({ k, n: state.people.filter((p) => p.markerStatus === k).length }));
  const located = state.people.filter((p) => p.lastLocation).map((p) => p.lastLocation!);

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 54 }}>
      <View style={[s.row, { alignItems: 'center', marginBottom: 12 }]}>
        <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800', flex: 1 }}>Authority</Text>
        <Pill label={state.mode.toUpperCase()} color={state.mode === 'live' ? colors.green : '#7c3aed'} />
        <Pill label={connected ? 'LIVE' : 'OFFLINE'} color={connected ? colors.green : colors.grey} />
        <Pressable onPress={onLogout}><Text style={{ color: colors.muted, marginLeft: 10 }}>Sign out</Text></Pressable>
      </View>
      {banner && <Banner title={banner.title} body={banner.body} color={colors.red} onClose={() => setBanner(null)} />}

      <View style={[s.row, { marginBottom: 12, flexWrap: 'wrap' }]}>
        {counts.map(({ k, n }) => <Pill key={k} label={`${n} ${M[k].label}`} color={M[k].color} />)}
      </View>

      <LiveMap people={state.people} zones={state.zones} height={300} fitKey={`${fitKey}-${state.disaster?.id}`}
        fitTo={place && !state.disaster ? [place] : state.disaster ? [state.disaster.epicenter, ...located] : located} />
      <Button label="Fit all people" color={colors.border} style={{ marginBottom: 12 }} onPress={() => setFitKey(`all-${Date.now()}`)} />

      <Card>
        <Title>Mode</Title>
        <View style={s.row}>
          {(['live', 'simulation'] as const).map((m) => (
            <Button key={m} label={m === 'live' ? 'Live' : 'Simulation'} style={{ flex: 1 }} color={state.mode === m ? colors.sky : colors.border}
              onPress={() => act('mode', () => post('/api/mode', { mode: m }))} />
          ))}
        </View>
      </Card>

      <Card>
        <Title>Location and affected area</Title>
        <View style={s.row}>
          <TextInput style={[s.input, { flex: 1 }]} value={query} onChangeText={setQuery} />
          <Button label="Find" busy={busy === 'find'} onPress={find} />
        </View>
        {place && <Muted>{place.label} ({place.lat.toFixed(3)}, {place.lng.toFixed(3)})</Muted>}
        {readings?.map((r) => <Muted key={r.category}>{r.available ? '●' : '○'} {r.category}: {r.summary}</Muted>)}
        <View style={[s.row, { marginTop: 10 }]}>
          {state.mode === 'simulation' ? (
            <>
              <Button label="Simulate at place" color={colors.red} style={{ flex: 1 }} disabled={!place} busy={busy === 'sim'}
                onPress={() => act('sim', () => post('/api/simulation/start', { center: place, label: place?.label }))} />
              <Button label="Simulate at devices" color={colors.red} style={{ flex: 1 }} busy={busy === 'simd'}
                onPress={() => act('simd', () => post('/api/simulation/start', { center: place, label: place?.label || 'Demo area', anchor: 'devices' }))} />
            </>
          ) : (
            <Button label="Scan live feeds" color={colors.red} style={{ flex: 1 }} disabled={!place} busy={busy === 'scan'}
              onPress={() => act('scan', () => post('/api/live/scan', { ...place }))} />
          )}
        </View>
        {state.disaster && (
          <>
            <Text style={[s.text, { marginTop: 10 }]}>{state.disaster.label}</Text>
            <Muted>M{state.disaster.magnitude.toFixed(1)} · {state.disaster.severity} · radius {state.disaster.affectedRadiusKm} km · {state.disaster.source}</Muted>
            <Button label="Reset / end event" color={colors.border} style={{ marginTop: 8 }}
              onPress={() => act('reset', () => post(state.mode === 'simulation' ? '/api/simulation/reset' : '/api/disaster/end'))} />
          </>
        )}
      </Card>

      <Card>
        <Title>Alerts and calls</Title>
        <View style={s.row}>
          <Button label="Push + voice alert" style={{ flex: 1 }} busy={busy === 'alert'} onPress={() => act('alert', () => post('/api/alerts'))} />
          <Button label="Call 3 numbers" color={colors.border} style={{ flex: 1 }} busy={busy === 'calls'}
            onPress={() => RNAlert.alert('Place calls?', 'Calls the 3 designated numbers.', [{ text: 'Cancel' }, { text: 'Call', onPress: () => void act('calls', () => post('/api/calls')) }])} />
        </View>
      </Card>

      <Card>
        <Title>Rescue requests</Title>
        {!state.requests.length && <Muted>None.</Muted>}
        {state.requests.slice(0, 10).map((r) => (
          <View key={r.id} style={{ paddingVertical: 6, opacity: isOpenRequest(r) ? 1 : 0.5 }}>
            <Text style={s.text}>{r.type === 'sos' ? '🆘 ' : ''}{r.personName} · {r.status.replace('_', ' ')}</Text>
            <Muted>{timeAgo(r.createdAt)}</Muted>
          </View>
        ))}
      </Card>
    </ScrollView>
  );
}
