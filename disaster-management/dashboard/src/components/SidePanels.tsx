import { useState } from 'react';
import type { Alert, Person, RescueRequest, Zone } from '@shared/types';
import { isOpenRequest, timeAgo, distanceKm } from '@shared/stateReducer';
import { api } from '../lib/api';
import { MARKER_ORDER, MARKERS } from '../lib/markers';
import { useNow } from '../lib/useNow';

const STATUS_LABEL: Record<string, string> = {
  pending: 'Pending', accepted: 'Accepted', en_route: 'En route', on_site: 'On site', rescued: 'Rescued', cancelled: 'Cancelled',
};

export function Legend({ people }: { people: Person[] }) {
  return (
    <section className="panel">
      <h2 className="panel-title">Registered people</h2>
      <div className="grid grid-cols-5 gap-2 text-center">
        {MARKER_ORDER.map((m) => (
          <div key={m}>
            <div className="text-xl font-semibold" style={{ color: MARKERS[m].color }}>{people.filter((p) => p.markerStatus === m).length}</div>
            <div className="text-[10px] leading-tight text-slate-400">{MARKERS[m].label}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Requests({ requests, people }: { requests: RescueRequest[]; people: Person[] }) {
  const now = useNow();
  const byId = new Map(people.map((p) => [p.id, p]));
  const sorted = [...requests].sort((a, b) => Number(isOpenRequest(b)) - Number(isOpenRequest(a)) || b.createdAt.localeCompare(a.createdAt));
  return (
    <section className="panel">
      <h2 className="panel-title">Rescue requests ({requests.filter(isOpenRequest).length} open)</h2>
      {!sorted.length && <p className="text-sm text-slate-500">No requests yet.</p>}
      <ul className="space-y-2">
        {sorted.slice(0, 12).map((r) => {
          const team = r.assignedTeamId ? byId.get(r.assignedTeamId) : r.suggestedTeamId ? byId.get(r.suggestedTeamId) : null;
          const person = byId.get(r.personId);
          const dist = team?.lastLocation && person?.lastLocation ? distanceKm(team.lastLocation, person.lastLocation) : null;
          return (
            <li key={r.id} className={`rounded-lg border p-2 text-sm ${isOpenRequest(r) ? 'border-red-800 bg-red-950/40' : 'border-slate-800 opacity-70'}`}>
              <div className="flex items-center justify-between">
                <span className="font-medium">{r.type === 'sos' ? '🆘 ' : ''}{r.personName}</span>
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${r.status === 'rescued' ? 'bg-emerald-700' : r.status === 'pending' ? 'bg-red-700' : 'bg-sky-700'}`}>{STATUS_LABEL[r.status]}</span>
              </div>
              <div className="mt-0.5 text-xs text-slate-400">
                {r.type.replace('_', ' ')} · {timeAgo(r.createdAt, now)}
                {team && <> · {r.assignedTeamId ? 'team' : 'suggested'}: {team.name}{dist != null && ` (${dist.toFixed(1)} km)`}</>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function PeopleList({ people, onSelect, selectedId }: { people: Person[]; onSelect: (id: string) => void; selectedId: string | null }) {
  const now = useNow();
  const order = (p: Person) => MARKER_ORDER.indexOf(p.markerStatus);
  return (
    <section className="panel">
      <h2 className="panel-title">Missing persons, teams and citizens</h2>
      <ul className="max-h-72 space-y-1 overflow-y-auto pr-1">
        {[...people].sort((a, b) => order(a) - order(b)).map((p) => (
          <li key={p.id}>
            <button onClick={() => onSelect(p.id)} className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-800 ${selectedId === p.id ? 'bg-slate-800' : ''}`}>
              <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: MARKERS[p.markerStatus].color }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{p.name} <span className="text-xs text-slate-500">{p.origin !== 'app' ? `· ${p.origin.replace('_', ' ')}` : ''}</span></span>
                <span className="block text-xs text-slate-400">
                  {p.lastLocation
                    ? <>±{p.lastLocation.accuracyM ?? '?'} m · {p.lastLocation.source.replace('_', ' ')} · {timeAgo(p.lastLocation.timestamp, now)}{p.locationStale && ' · outdated'}</>
                    : 'No location yet'}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PersonDetail({ person }: { person: Person }) {
  const now = useNow();
  const l = person.lastLocation;
  return (
    <section className="panel text-sm">
      <h2 className="panel-title">Selected: {person.name}</h2>
      <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-slate-500">Status</dt><dd style={{ color: MARKERS[person.markerStatus].color }}>{MARKERS[person.markerStatus].label} ({person.selfStatus})</dd>
        <dt className="text-slate-500">Last known</dt><dd>{l ? `${l.lat.toFixed(5)}, ${l.lng.toFixed(5)}` : 'n/a'}</dd>
        <dt className="text-slate-500">Accuracy</dt><dd>{l ? `±${l.accuracyM ?? '?'} m (${l.source.replace('_', ' ')})` : 'n/a'}</dd>
        <dt className="text-slate-500">Updated</dt><dd>{l ? `${timeAgo(l.timestamp, now)}${person.locationStale ? ' (outdated)' : ''}` : 'n/a'}</dd>
        <dt className="text-slate-500">Zone</dt><dd>{person.zoneState.replace('_', ' ')}</dd>
        {person.homeAddress && <><dt className="text-slate-500">Home (ref.)</dt><dd className="text-slate-400">{person.homeAddress.text}: reference only, not a current location</dd></>}
      </dl>
    </section>
  );
}

export function SafeZones({ zones }: { zones: Zone[] }) {
  const safe = zones.filter((z) => z.type === 'safe');
  const danger = zones.find((z) => z.type === 'danger');
  if (!zones.length) return null;
  return (
    <section className="panel">
      <h2 className="panel-title">Zones</h2>
      <ul className="space-y-1 text-xs">
        {danger && <li className="text-red-400">● {danger.name}: radius {danger.radiusKm} km ({danger.severity})</li>}
        {safe.map((z) => (
          <li key={z.id} className="text-emerald-400">● {z.name}{danger ? ` · ${distanceKm(z.center, danger.center).toFixed(1)} km from epicentre` : ''}</li>
        ))}
      </ul>
    </section>
  );
}

export function Alerts({ alerts }: { alerts: Alert[] }) {
  const now = useNow();
  return (
    <section className="panel">
      <h2 className="panel-title">Alerts sent</h2>
      {!alerts.length && <p className="text-sm text-slate-500">None yet.</p>}
      <ul className="max-h-40 space-y-1.5 overflow-y-auto text-xs">
        {alerts.map((a) => (
          <li key={a.id}><b className="text-slate-200">{a.title}</b> <span className="text-slate-500">{timeAgo(a.createdAt, now)}</span>
            <div className="text-slate-400">{a.voice.ta}</div></li>
        ))}
      </ul>
    </section>
  );
}

/** Family missing-person / community reports for people without the app (requirement 6). */
export function ReportForm({ token, defaultPoint }: { token: string; defaultPoint: { lat: number; lng: number } | null }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ kind: 'family_missing', name: '', phone: '', description: '', lat: '', lng: '', home: '' });
  const [msg, setMsg] = useState('');
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    try {
      const lat = parseFloat(form.lat); const lng = parseFloat(form.lng);
      await api('/api/reports', {
        token,
        body: {
          kind: form.kind, name: form.name, phone: form.phone || undefined, description: form.description,
          lastSeen: Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng, accuracyM: 500 } : undefined,
          homeAddress: form.home ? { text: form.home, lat: null, lng: null } : undefined,
        },
      });
      setMsg('Report filed.');
      setForm({ ...form, name: '', phone: '', description: '', home: '' });
    } catch (err) { setMsg((err as Error).message); }
  }

  return (
    <section className="panel">
      <button className="panel-title mb-0 flex w-full justify-between" onClick={() => setOpen(!open)}>
        <span>Report missing person / sighting</span><span>{open ? '−' : '+'}</span>
      </button>
      {open && (
        <form onSubmit={submit} className="mt-3 space-y-2">
          <select className="input" value={form.kind} onChange={set('kind')}>
            <option value="family_missing">Family: missing person</option>
            <option value="community_sighting">Community: sighting</option>
          </select>
          <input className="input" placeholder="Name" value={form.name} onChange={set('name')} required />
          <input className="input" placeholder="Phone (links to an existing record)" value={form.phone} onChange={set('phone')} />
          <input className="input" placeholder="Description / last seen" value={form.description} onChange={set('description')} />
          <div className="flex gap-2">
            <input className="input" placeholder="Last seen lat" value={form.lat} onChange={set('lat')} />
            <input className="input" placeholder="lng" value={form.lng} onChange={set('lng')} />
          </div>
          {defaultPoint && <button type="button" className="text-xs text-sky-400" onClick={() => setForm({ ...form, lat: defaultPoint.lat.toFixed(5), lng: defaultPoint.lng.toFixed(5) })}>Use selected location</button>}
          <input className="input" placeholder="Home address (reference only)" value={form.home} onChange={set('home')} />
          <button className="btn-primary w-full">File report</button>
          {msg && <p className="text-xs text-slate-300">{msg}</p>}
        </form>
      )}
    </section>
  );
}
