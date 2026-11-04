import { useCallback, useState } from 'react';
import type { Alert } from '@shared/types';
import { Login, type Session } from './components/Login';
import { MapView, type Focus } from './components/MapView';
import { ControlPanel, type Place } from './components/ControlPanel';
import { Alerts, Legend, PeopleList, PersonDetail, ReportForm, Requests, SafeZones } from './components/SidePanels';
import { useLiveState } from './lib/useLiveState';
import { speakAlert, type VoiceLang } from './lib/speech';
import { SEVERITY_COLOR } from './lib/markers';

const SESSION_KEY = 'dms.session';

function loadSession(): Session | null {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; }
}

export default function App() {
  const [session, setSession] = useState<Session | null>(loadSession);
  const login = (s: Session) => { try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch { /* private mode */ } setSession(s); };
  const logout = useCallback(() => { try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ } setSession(null); }, []);
  if (!session) return <Login onLogin={login} />;
  return <Dashboard session={session} onLogout={logout} />;
}

function Dashboard({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const [voiceLang, setVoiceLang] = useState<VoiceLang>('both');
  const [speakOnLaptop, setSpeakOnLaptop] = useState(true);
  const [place, setPlace] = useState<Place | null>(null);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [banner, setBanner] = useState<Alert | null>(null);

  const onAlert = useCallback((a: Alert) => {
    setBanner(a);
    if (speakOnLaptop) speakAlert(a.voice, voiceLang);
  }, [speakOnLaptop, voiceLang]);
  const { state, connected, calls } = useLiveState(session.token, { onAlert, onUnauthorized: onLogout });

  const doFocus = (f: Omit<Focus, 'nonce'>) => setFocus({ ...f, nonce: Date.now() });
  const selected = state.people.find((p) => p.id === selectedId) || null;
  const selectPerson = (id: string) => {
    setSelectedId(id);
    const p = state.people.find((x) => x.id === id);
    if (p?.lastLocation) doFocus({ center: p.lastLocation, zoom: 15 });
  };
  const sev = state.disaster?.severity;

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-slate-800 bg-slate-900 px-4 py-2.5">
        <h1 className="text-sm font-semibold">Disaster Command</h1>
        <span className={`rounded px-2 py-0.5 text-xs font-medium ${state.mode === 'live' ? 'bg-emerald-800' : 'bg-violet-800'}`}>{state.mode === 'live' ? 'LIVE' : 'SIMULATION'}</span>
        {sev && <span className={`rounded px-2 py-0.5 text-xs font-semibold ${SEVERITY_COLOR[sev]}`}>{sev} · M{state.disaster!.magnitude.toFixed(1)}</span>}
        {banner && <span className="hidden truncate text-xs text-amber-300 md:inline">Last alert: {banner.title}</span>}
        <span className="ml-auto flex items-center gap-1.5 text-xs text-slate-400">
          <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-500' : 'bg-red-500'}`} />{connected ? 'Real-time connected' : 'Reconnecting…'}
        </span>
        <span className="text-xs text-slate-400">{session.user.name}</span>
        <button className="btn-ghost py-1 text-xs" onClick={onLogout}>Sign out</button>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[340px,1fr,360px]">
        <aside className="min-h-0 overflow-y-auto border-r border-slate-800 p-3">
          <ControlPanel token={session.token} mode={state.mode} disaster={state.disaster} tracking={state.tracking}
            place={place} onPlace={setPlace} onFocus={doFocus} voiceLang={voiceLang} onVoiceLang={setVoiceLang}
            speakOnLaptop={speakOnLaptop} onSpeakOnLaptop={setSpeakOnLaptop} callResults={calls?.results || null} />
        </aside>
        <main className="relative h-[60vh] min-h-0 lg:h-auto">
          <MapView people={state.people} zones={state.zones} disaster={state.disaster} selected={place}
            focus={focus} onSelectPerson={selectPerson} />
          <button className="btn-ghost absolute bottom-4 left-4 z-[1000] bg-slate-900/90 text-xs"
            onClick={() => {
              const pts = state.people.filter((p) => p.lastLocation && p.origin === 'app').map((p) => p.lastLocation!);
              if (!pts.length) return;
              const lat = pts.map((p) => p.lat); const lng = pts.map((p) => p.lng);
              doFocus({ center: pts[0], bounds: { north: Math.max(...lat) + 0.005, south: Math.min(...lat) - 0.005, east: Math.max(...lng) + 0.005, west: Math.min(...lng) - 0.005 } });
            }}>Focus on devices</button>
        </main>
        <aside className="min-h-0 space-y-3 overflow-y-auto border-l border-slate-800 p-3">
          <Legend people={state.people} />
          <Requests requests={state.requests} people={state.people} />
          {selected && <PersonDetail person={selected} />}
          <PeopleList people={state.people} onSelect={selectPerson} selectedId={selectedId} />
          <SafeZones zones={state.zones} />
          <ReportForm token={session.token} defaultPoint={place} />
          <Alerts alerts={state.alerts} />
        </aside>
      </div>
    </div>
  );
}
