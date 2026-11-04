import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, Text, Vibration, View, Alert as RNAlert } from 'react-native';
import * as Location from 'expo-location';
import events from '../../../shared/events.json';
import { distanceKm, isOpenRequest, timeAgo } from '../../../shared/stateReducer';
import type { GeoPoint, Person, RescueRequest, RescueStatus } from '../../../shared/types';
import { api } from '../api';
import { useLiveState } from '../useLiveState';
import type { Session } from '../session';
import { requestLocationPermission, toFix } from '../services/location';
import { notifyLocal, registerForPush } from '../services/notifications';
import { speakAlert } from '../services/speech';
import { LiveMap } from '../components/LiveMap';
import { Banner, Button, Card, Muted, Pill, Title, colors, s } from '../components/ui';

const C = events.clientToServer;
const NEXT: Partial<Record<RescueStatus, { status: RescueStatus; label: string; color: string }>> = {
  accepted: { status: 'en_route', label: 'Mark en route', color: colors.sky },
  en_route: { status: 'on_site', label: 'Arrived on site', color: colors.orange },
  on_site: { status: 'rescued', label: 'Found / Rescued', color: colors.green },
};
const STATUS_COLOR: Record<string, string> = { pending: colors.red, accepted: colors.sky, en_route: colors.sky, on_site: colors.orange, rescued: colors.green, cancelled: colors.grey };
const SEND_EVERY_MS = 10000; // rescue teams are on powered duty devices: frequent updates

interface Route { points: GeoPoint[]; distanceM: number; durationS: number | null; provider: string }

export function RescueScreen({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const [me, setMe] = useState<GeoPoint & { accuracyM: number | null } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [route, setRoute] = useState<Route | null>(null);
  const [banner, setBanner] = useState<{ title: string; body: string } | null>(null);
  const [tab, setTab] = useState<'requests' | 'people'>('requests');
  const [busy, setBusy] = useState<string | null>(null);
  const lastSent = useRef(0);

  const onRescueCreated = useCallback((r: RescueRequest) => {
    setBanner({ title: `New ${r.type === 'sos' ? 'SOS' : 'request'}: ${r.personName}`, body: 'Tap the request to accept and navigate.' });
    setSelectedId(r.id);
    setTab('requests');
    Vibration.vibrate([0, 600, 200, 600]);
    void speakAlert({ en: `New ${r.type === 'sos' ? 'S O S' : 'help'} request from ${r.personName}.`, ta: 'புதிய அவசர உதவி கோரிக்கை.' }, 'both');
    void notifyLocal(`New ${r.type.toUpperCase()}: ${r.personName}`, 'Open the app to accept.');
  }, []);
  const { state, connected, emit } = useLiveState(session.token, {
    onRescueCreated, onUnauthorized: onLogout,
    onAlert: (a) => { setBanner({ title: a.title, body: a.body }); void speakAlert(a.voice, 'both'); },
  });

  // Own GPS: watched continuously for distance/navigation, sent at most every 10 s.
  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    registerForPush(session.token).catch(() => {});
    (async () => {
      if (!(await requestLocationPermission())) return;
      sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: 5000, distanceInterval: 5 }, (pos) => {
        const fix = toFix(pos, 'gps');
        setMe({ lat: fix.lat, lng: fix.lng, accuracyM: fix.accuracyM });
        if (Date.now() - lastSent.current >= SEND_EVERY_MS) {
          lastSent.current = Date.now();
          emit(C.LOCATION_UPDATE, { fix }).catch(() => { lastSent.current = 0; });
        }
      });
    })();
    return () => sub?.remove();
  }, [session.token, emit]);

  const people = new Map(state.people.map((p) => [p.id, p]));
  const requests = [...state.requests].sort((a, b) =>
    Number(isOpenRequest(b)) - Number(isOpenRequest(a)) || Number(b.type === 'sos') - Number(a.type === 'sos') || b.createdAt.localeCompare(a.createdAt));
  const selected = state.requests.find((r) => r.id === selectedId) || null;
  const target: Person | undefined = selected ? people.get(selected.personId) : undefined;
  const targetLoc = target?.lastLocation || selected?.location || null;
  const dist = me && targetLoc ? distanceKm(me, targetLoc) : null;
  const myPersonId = session.user.personId;
  const mine = selected && (selected.assignedTeamId === myPersonId);

  async function act(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try { await fn(); } catch (e) { RNAlert.alert('Action failed', (e as Error).message); } finally { setBusy(null); }
  }
  const loadRoute = () => act('route', async () => {
    if (!me || !targetLoc) throw new Error('Waiting for both GPS positions');
    setRoute(await api<Route>(`/api/geo/directions?from=${me.lat},${me.lng}&to=${targetLoc.lat},${targetLoc.lng}`, { token: session.token }));
  });
  /** Hands turn-by-turn to whatever map app is installed (free); falls back to OSM's web router. */
  const navigate = async () => {
    if (!targetLoc) return;
    const { lat, lng } = targetLoc;
    const label = encodeURIComponent(selected?.personName || 'Rescue target');
    const native = Platform.OS === 'ios' ? `maps://?daddr=${lat},${lng}` : `geo:${lat},${lng}?q=${lat},${lng}(${label})`;
    const from = me ? `${me.lat},${me.lng}` : '';
    const web = `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${from}%3B${lat},${lng}`;
    try { await Linking.openURL(native); } catch { await Linking.openURL(web); }
  };

  const missing = state.people.filter((p) => p.kind === 'citizen' && (p.origin === 'family_report' || p.origin === 'community_report' || p.markerStatus === 'unavailable'));
  const verify = (p: Person, outcome: 'safe' | 'needs_rescue') => act(`verify-${p.id}`, () =>
    api(`/api/people/${p.id}/verify`, { token: session.token, body: { outcome, fix: me ? { ...me, timestamp: new Date().toISOString() } : undefined } }));

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 54 }}>
      <View style={[s.row, { alignItems: 'center', marginBottom: 12 }]}>
        <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800', flex: 1 }}>{session.user.name}</Text>
        <Pill label={connected ? 'LIVE' : 'OFFLINE'} color={connected ? colors.green : colors.grey} />
        <Pressable onPress={onLogout}><Text style={{ color: colors.muted, marginLeft: 10 }}>Sign out</Text></Pressable>
      </View>
      {banner && <Banner title={banner.title} body={banner.body} color={colors.red} onClose={() => setBanner(null)} />}
      {state.disaster && <Muted>{state.disaster.label} · M{state.disaster.magnitude.toFixed(1)} {state.disaster.severity} · {state.mode}</Muted>}

      <LiveMap people={state.people.filter((p) => p.id !== myPersonId)} zones={state.zones} me={me} route={route?.points}
        selectedId={target?.id} onSelect={(pid) => { const r = state.requests.find((x) => x.personId === pid && isOpenRequest(x)); if (r) setSelectedId(r.id); }}
        fitKey={`${selectedId}-${!!me}-${!!targetLoc}`} fitTo={[...(me ? [me] : []), ...(targetLoc ? [targetLoc] : [])]} height={320} />

      {selected && (
        <Card style={{ borderColor: STATUS_COLOR[selected.status] }}>
          <View style={[s.row, { alignItems: 'center', marginBottom: 6 }]}>
            <Text style={[s.text, { fontWeight: '800', flex: 1 }]}>{selected.type === 'sos' ? '🆘 ' : ''}{selected.personName}</Text>
            <Pill label={selected.status.replace('_', ' ').toUpperCase()} color={STATUS_COLOR[selected.status]} />
          </View>
          {targetLoc ? (
            <>
              <Text style={s.text}>Last known: {targetLoc.lat.toFixed(5)}, {targetLoc.lng.toFixed(5)}</Text>
              <Muted>Accuracy ±{targetLoc.accuracyM ?? '?'} m · {targetLoc.source.replace('_', ' ')} · updated {timeAgo(targetLoc.timestamp)}{target?.locationStale ? ' · OUTDATED' : ''}</Muted>
            </>
          ) : <Muted>No location for this person yet.</Muted>}
          {target?.homeAddress && <Muted>Home (reference only): {target.homeAddress.text}</Muted>}
          <Text style={[s.text, { marginTop: 6 }]}>
            Distance: {dist != null ? (dist < 1 ? `${Math.round(dist * 1000)} m` : `${dist.toFixed(2)} km`) : 'waiting for GPS…'}
            {route ? ` · route ${(route.distanceM / 1000).toFixed(2)} km${route.durationS ? `, ~${Math.round(route.durationS / 60)} min` : ''} (${route.provider})` : ''}
          </Text>
          {me && <Muted>My GPS: {me.lat.toFixed(5)}, {me.lng.toFixed(5)} (±{me.accuracyM ?? '?'} m)</Muted>}

          <View style={[s.row, { marginTop: 10 }]}>
            {selected.status === 'pending' && (
              <Button label="Accept" color={colors.red} style={{ flex: 1 }} busy={busy === 'accept'}
                onPress={() => act('accept', () => emit(C.RESCUE_ACCEPT, { requestId: selected.id }))} />
            )}
            {mine && NEXT[selected.status] && (
              <Button label={NEXT[selected.status]!.label} color={NEXT[selected.status]!.color} style={{ flex: 1 }} busy={busy === 'progress'}
                onPress={() => act('progress', () => emit(C.RESCUE_PROGRESS, { requestId: selected.id, status: NEXT[selected.status]!.status }))} />
            )}
          </View>
          {mine && selected.status !== 'on_site' && isOpenRequest(selected) && (
            <Button label="Found / Rescued" color={colors.green} style={{ marginTop: 8 }} busy={busy === 'rescued'}
              onPress={() => act('rescued', () => emit(C.RESCUE_PROGRESS, { requestId: selected.id, status: 'rescued' }))} />
          )}
          {isOpenRequest(selected) && (
            <View style={[s.row, { marginTop: 8 }]}>
              <Button label="Show route" color={colors.border} style={{ flex: 1 }} busy={busy === 'route'} onPress={loadRoute} />
              <Button label="Navigate ↗" color={colors.blue} style={{ flex: 1 }} onPress={navigate} disabled={!targetLoc} />
            </View>
          )}
        </Card>
      )}

      <View style={[s.row, { marginBottom: 10 }]}>
        <Button label={`Requests (${state.requests.filter(isOpenRequest).length})`} style={{ flex: 1 }} color={tab === 'requests' ? colors.sky : colors.border} onPress={() => setTab('requests')} />
        <Button label={`Missing / unverified (${missing.length})`} style={{ flex: 1 }} color={tab === 'people' ? colors.sky : colors.border} onPress={() => setTab('people')} />
      </View>

      {tab === 'requests' && (
        <Card>
          <Title>Rescue requests</Title>
          {!requests.length && <Muted>No requests. You will be alerted when an SOS arrives.</Muted>}
          {requests.slice(0, 15).map((r) => {
            const loc = people.get(r.personId)?.lastLocation || r.location;
            const d = me && loc ? distanceKm(me, loc) : null;
            return (
              <Pressable key={r.id} onPress={() => { setSelectedId(r.id); setRoute(null); }}
                style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border, opacity: isOpenRequest(r) ? 1 : 0.5 }}>
                <View style={[s.row, { alignItems: 'center' }]}>
                  <Text style={[s.text, { flex: 1, fontWeight: r.id === selectedId ? '800' : '500' }]}>{r.type === 'sos' ? '🆘 ' : ''}{r.personName}</Text>
                  <Pill label={r.status.replace('_', ' ')} color={STATUS_COLOR[r.status]} />
                </View>
                <Muted>{r.type.replace('_', ' ')} · {timeAgo(r.createdAt)}{d != null ? ` · ${d.toFixed(2)} km away` : ''}{r.suggestedTeamId === myPersonId && r.status === 'pending' ? ' · suggested for you' : ''}</Muted>
              </Pressable>
            );
          })}
        </Card>
      )}

      {tab === 'people' && (
        <Card>
          <Title>Missing persons and unverified</Title>
          {!missing.length && <Muted>No missing-person records.</Muted>}
          {missing.map((p) => (
            <View key={p.id} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <Text style={[s.text, { fontWeight: '700' }]}>{p.name} <Text style={s.muted}>· {p.origin.replace('_', ' ')}</Text></Text>
              <Muted>{p.lastLocation ? `Last known ${p.lastLocation.lat.toFixed(4)}, ${p.lastLocation.lng.toFixed(4)} ±${p.lastLocation.accuracyM ?? '?'} m · ${timeAgo(p.lastLocation.timestamp)}` : 'No location'}</Muted>
              {p.homeAddress && <Muted>Home (reference only): {p.homeAddress.text}</Muted>}
              <View style={[s.row, { marginTop: 6 }]}>
                <Button label="Verified safe" color={colors.green} style={{ flex: 1 }} busy={busy === `verify-${p.id}`} onPress={() => verify(p, 'safe')} />
                <Button label="Needs rescue" color={colors.red} style={{ flex: 1 }} onPress={() => verify(p, 'needs_rescue')} />
              </View>
            </View>
          ))}
        </Card>
      )}
    </ScrollView>
  );
}
