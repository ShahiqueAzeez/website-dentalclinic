import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert as RNAlert, Pressable, ScrollView, Text, Vibration, View } from 'react-native';
import events from '../../../shared/events.json';
import { distanceKm, isOpenRequest, timeAgo } from '../../../shared/stateReducer';
import type { Alert, LocationFix, Person, ZoneWarning } from '../../../shared/types';
import { useLiveState } from '../useLiveState';
import type { Session } from '../session';
import { IntervalTracker, getBestFix, hasLocationPermission, requestLocationPermission } from '../services/location';
import { syncBackgroundTracking, stopBackgroundTracking } from '../services/backgroundLocation';
import { notifyLocal, registerForPush } from '../services/notifications';
import { speakAlert, speakOnce, type VoiceLang } from '../services/speech';
import { LiveMap } from '../components/LiveMap';
import { Banner, Button, Card, Muted, Pill, Title, colors, s } from '../components/ui';

const C = events.clientToServer;
const fmt = (ms: number) => (ms >= 60000 ? `${Math.round(ms / 6000) / 10} min` : `${Math.round(ms / 1000)} s`);
const STATUS_TEXT: Record<string, string> = {
  pending: 'Request sent. Finding a rescue team…', accepted: 'A rescue team accepted your request.',
  en_route: 'Rescue team is on the way.', on_site: 'Rescue team has arrived.',
};

export function CitizenScreen({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const [lang, setLang] = useState<VoiceLang>('both');
  const [banner, setBanner] = useState<{ title: string; body: string; color: string } | null>(null);
  const [lastFix, setLastFix] = useState<LocationFix | null>(null);
  const [permission, setPermission] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pushToken, setPushToken] = useState<string | null>(null);
  const langRef = useRef(lang);
  useEffect(() => { langRef.current = lang; }, [lang]);

  const onAlert = useCallback((a: Alert) => {
    setBanner({ title: a.title, body: a.voice.en, color: colors.red });
    Vibration.vibrate([0, 400, 200, 400]);
    speakOnce(a.id, a.voice, langRef.current);
    if (!pushToken) void notifyLocal(a.title, a.body); // Expo Go / no FCM: still surface a notification
  }, [pushToken]);
  const onZoneWarning = useCallback((w: ZoneWarning) => {
    const color = w.kind === 'inside_danger' ? colors.red : w.kind === 'approaching_danger' ? colors.orange : colors.green;
    setBanner({ title: w.kind === 'safe_zone_notice' ? 'Stay in the safe zone' : 'Danger zone warning', body: w.message.en, color });
    Vibration.vibrate(300);
    void speakAlert(w.message, langRef.current);
  }, []);

  const { state, connected, emit } = useLiveState(session.token, { onAlert, onZoneWarning, onUnauthorized: onLogout });
  const me: Person | undefined = state.people[0];
  const myRequest = state.requests.find(isOpenRequest);

  const send = useCallback(async (fix: LocationFix | null) => {
    if (!fix) return; // server will mark the last fix outdated (Grey)
    setLastFix(fix);
    await emit(C.LOCATION_UPDATE, { fix });
  }, [emit]);
  const tracker = useMemo(() => new IntervalTracker(send), [send]);

  // Start monitoring automatically if permission was previously granted.
  useEffect(() => {
    registerForPush(session.token).then(setPushToken).catch(() => {});
    hasLocationPermission().then(setPermission);
    return () => tracker.stop();
  }, [session.token, tracker]);
  useEffect(() => {
    if (!permission || !connected) return;
    tracker.start(state.tracking.intervalMs);
  }, [permission, connected, tracker, state.tracking.intervalMs]);
  useEffect(() => {
    tracker.setInterval(state.tracking.intervalMs);
    if (permission) void syncBackgroundTracking(state.tracking.intervalMs);
  }, [state.tracking.intervalMs, permission, tracker]);

  const enableLocation = async () => setPermission(await requestLocationPermission());

  async function sendStatus(status: 'safe' | 'need_help' | 'sos') {
    setBusy(status);
    try {
      const fix = await getBestFix();
      if (fix) setLastFix(fix);
      const res = await emit<{ voice: { en: string; ta: string } | null }>(C.CITIZEN_STATUS, { status, fix: fix || undefined });
      if (res.voice) void speakAlert(res.voice, lang);
      setBanner(status === 'safe'
        ? { title: 'Marked safe', body: 'Authorities can see you are safe.', color: colors.green }
        : { title: status === 'sos' ? 'SOS sent' : 'Help request sent', body: 'Stay where you are if it is safe. Keep this app open.', color: colors.red });
    } catch (e) {
      RNAlert.alert('Could not send', (e as Error).message);
    } finally { setBusy(null); }
  }

  const confirmSos = () => RNAlert.alert('Send SOS?', 'Your live location will be sent to rescue teams.', [
    { text: 'Cancel', style: 'cancel' }, { text: 'SEND SOS', style: 'destructive', onPress: () => void sendStatus('sos') },
  ]);

  const here = lastFix || me?.lastLocation || null;
  const safeZones = state.zones.filter((z) => z.type === 'safe');
  const nearestSafe = here ? safeZones.map((z) => ({ z, d: distanceKm(here, z.center) })).sort((a, b) => a.d - b.d)[0] : null;
  const latestAlert = state.alerts[0];

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 54 }}>
      <View style={[s.row, { alignItems: 'center', marginBottom: 12 }]}>
        <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800', flex: 1 }}>{session.user.name}</Text>
        <Pill label={connected ? 'LIVE' : 'OFFLINE'} color={connected ? colors.green : colors.grey} />
        <Pressable onPress={onLogout}><Text style={{ color: colors.muted, marginLeft: 10 }}>Sign out</Text></Pressable>
      </View>

      {banner && <Banner {...banner} onClose={() => setBanner(null)} />}
      {myRequest && <Banner title={STATUS_TEXT[myRequest.status] || 'Request open'} body={`Request ${myRequest.type.toUpperCase()} · ${timeAgo(myRequest.createdAt)}`} color={colors.blue} />}

      <View style={[s.row, { marginBottom: 12 }]}>
        <Button label="I'm Safe" color={colors.green} style={{ flex: 1 }} busy={busy === 'safe'} onPress={() => void sendStatus('safe')} />
        <Button label="Need Help" color={colors.orange} style={{ flex: 1 }} busy={busy === 'need_help'} onPress={() => void sendStatus('need_help')} />
      </View>
      <Button label="SOS" big color={colors.red} busy={busy === 'sos'} onPress={confirmSos} style={{ marginBottom: 12 }} />

      <Card>
        <Title>Situation</Title>
        {state.disaster
          ? <Text style={s.text}>{state.disaster.label}: M{state.disaster.magnitude.toFixed(1)} · <Text style={{ fontWeight: '800' }}>{state.disaster.severity}</Text></Text>
          : <Text style={s.text}>No active disaster.</Text>}
        <Muted>Location is shared every {fmt(state.tracking.intervalMs)} ({state.tracking.severity}).</Muted>
        {latestAlert && <Muted>Latest alert: {latestAlert.title} ({timeAgo(latestAlert.createdAt)})</Muted>}
        {latestAlert && <Button label="Replay voice alert" color={colors.border} style={{ marginTop: 8 }} onPress={() => void speakAlert(latestAlert.voice, lang)} />}
      </Card>

      <Card>
        <Title>My location</Title>
        {permission === false && (
          <>
            <Muted>Location sharing is off. Rescue teams will only see your last known position.</Muted>
            <Button label="Enable location sharing" style={{ marginTop: 8 }} onPress={enableLocation} />
          </>
        )}
        {here
          ? <>
              <Text style={s.text}>{here.lat.toFixed(5)}, {here.lng.toFixed(5)}</Text>
              <Muted>±{here.accuracyM ?? '?'} m · {here.source.replace('_', ' ')} · {timeAgo(here.timestamp)}</Muted>
            </>
          : permission !== false && <Muted>Waiting for first fix…</Muted>}
        {me && <Muted>Map status: {me.markerStatus.replace('_', ' ')} · zone: {me.zoneState.replace('_', ' ')}</Muted>}
      </Card>

      {state.zones.length > 0 && (
        <Card>
          <Title>Safe zones</Title>
          {nearestSafe && <Text style={[s.text, { marginBottom: 6 }]}>Nearest: {nearestSafe.z.name}, {nearestSafe.d.toFixed(1)} km</Text>}
          <LiveMap people={me ? [me] : []} zones={state.zones} height={220}
            fitKey={`${state.disaster?.id}-${!!here}`} fitTo={[...(here ? [here] : []), ...(nearestSafe ? [nearestSafe.z.center] : [])]} />
        </Card>
      )}

      <Card>
        <Title>Voice alerts</Title>
        <View style={s.row}>
          {(['both', 'en', 'ta'] as VoiceLang[]).map((l) => (
            <Button key={l} label={l === 'both' ? 'English + தமிழ்' : l === 'en' ? 'English' : 'தமிழ்'} style={{ flex: 1 }}
              color={lang === l ? colors.sky : colors.border} onPress={() => setLang(l)} />
          ))}
        </View>
      </Card>
      <Button label="Stop background sharing" color={colors.border} onPress={() => void stopBackgroundTracking()} />
    </ScrollView>
  );
}
