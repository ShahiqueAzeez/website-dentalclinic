import { useState } from 'react';
import type { Disaster, FeedReading, GeoPoint, Mode, TrackingInterval } from '@shared/types';
import severity from '@shared/severity.json';
import { api } from '../lib/api';
import type { VoiceLang } from '../lib/speech';
import type { Focus } from './MapView';

export interface Place { label: string; lat: number; lng: number; bounds: Focus['bounds']; provider: string }

interface Props {
  token: string;
  mode: Mode;
  disaster: Disaster | null;
  tracking: TrackingInterval;
  place: Place | null;
  onPlace: (p: Place) => void;
  onFocus: (f: Omit<Focus, 'nonce'>) => void;
  voiceLang: VoiceLang;
  onVoiceLang: (v: VoiceLang) => void;
  speakOnLaptop: boolean;
  onSpeakOnLaptop: (v: boolean) => void;
  callResults: { to: string; ok: boolean; provider: string; error?: string }[] | null;
}

const fmtInterval = (ms: number) => (ms >= 60000 ? `${(ms / 60000).toFixed(ms % 60000 ? 1 : 0)} min` : `${Math.round(ms / 1000)} s`);

export function ControlPanel(p: Props) {
  const [query, setQuery] = useState('Japan');
  const [readings, setReadings] = useState<FeedReading[] | null>(null);
  const [anchor, setAnchor] = useState<'selected' | 'devices'>('selected');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  async function run<T>(key: string, fn: () => Promise<T>) {
    setBusy(key); setError(''); setNote('');
    try { return await fn(); } catch (e) { setError((e as Error).message); return undefined; } finally { setBusy(null); }
  }

  const search = (e: React.FormEvent) => {
    e.preventDefault();
    run('geocode', async () => {
      const place = await api<Place>(`/api/geo/geocode?q=${encodeURIComponent(query)}`, { token: p.token });
      p.onPlace(place);
      p.onFocus({ center: place, zoom: 6, bounds: place.bounds });
      setReadings(null);
      const info = await api<{ readings: FeedReading[] }>(`/api/geo/info?lat=${place.lat}&lng=${place.lng}`, { token: p.token });
      setReadings(info.readings);
    });
  };

  const center: GeoPoint | null = p.place ? { lat: p.place.lat, lng: p.place.lng } : null;

  return (
    <div className="space-y-4">
      <section className="panel">
        <h2 className="panel-title">Operating mode</h2>
        <div className="grid grid-cols-2 gap-2">
          {(['live', 'simulation'] as Mode[]).map((m) => (
            <button key={m} className={p.mode === m ? 'btn-primary' : 'btn-ghost'} disabled={!!busy}
              onClick={() => run('mode', () => api('/api/mode', { token: p.token, body: { mode: m } }))}>
              {m === 'live' ? 'Live' : 'Simulation'}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-400">
          {p.mode === 'live' ? 'Real feeds and real device locations.' : 'Controlled earthquake progression and simulated people.'}
          {' '}Citizen tracking: every <b className="text-slate-200">{fmtInterval(p.tracking.intervalMs)}</b> ({p.tracking.severity}).
        </p>
      </section>

      <section className="panel">
        <h2 className="panel-title">1 · Select location</h2>
        <form onSubmit={search} className="flex gap-2">
          <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. Japan, Chennai" />
          <button className="btn-primary" disabled={!!busy || !query}>{busy === 'geocode' ? '…' : 'Find'}</button>
        </form>
        {p.place && (
          <p className="mt-2 text-sm"><span className="text-slate-200">{p.place.label}</span>
            <span className="text-slate-500"> · {p.place.lat.toFixed(3)}, {p.place.lng.toFixed(3)} · {p.place.provider}</span></p>
        )}
        {readings && (
          <ul className="mt-3 space-y-1.5 text-xs">
            {readings.map((r) => (
              <li key={r.category} className="flex gap-2">
                <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${r.available ? 'bg-emerald-500' : 'bg-slate-600'}`} />
                <span><b className="capitalize text-slate-300">{r.category}</b> <span className="text-slate-400">{r.summary}</span></span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <h2 className="panel-title">2 · Identify affected area</h2>
        {p.mode === 'simulation' ? (
          <div className="space-y-2">
            <div className="flex gap-3 text-xs text-slate-300">
              <label className="flex items-center gap-1"><input type="radio" checked={anchor === 'selected'} onChange={() => setAnchor('selected')} /> Selected location</label>
              <label className="flex items-center gap-1"><input type="radio" checked={anchor === 'devices'} onChange={() => setAnchor('devices')} /> Centre on registered devices</label>
            </div>
            <button className="btn-danger w-full" disabled={!!busy || (anchor === 'selected' && !center)}
              onClick={() => run('sim', () => api('/api/simulation/start', { token: p.token, body: { center, label: p.place?.label || 'Demo area', anchor } }))}>
              Start simulated earthquake
            </button>
          </div>
        ) : (
          <button className="btn-danger w-full" disabled={!!busy || !center}
            onClick={() => run('scan', async () => {
              const r = await api<{ usedFallback: boolean }>('/api/live/scan', { token: p.token, body: { ...center, label: p.place?.label } });
              setNote(r.usedFallback ? 'No live earthquake nearby: generated a simulated earthquake.' : 'Live earthquake found and loaded.');
            })}>
            {busy === 'scan' ? 'Scanning feeds…' : 'Scan live feeds and identify area'}
          </button>
        )}
        {p.disaster && (
          <div className="mt-3 space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-medium">{p.disaster.label}</span>
              <span className="text-xs text-slate-400">{p.disaster.source.replace('_', ' ')}</span>
            </div>
            <div className="text-xs text-slate-400">M{p.disaster.magnitude.toFixed(1)} · {p.disaster.severity} · radius {p.disaster.affectedRadiusKm} km</div>
            <ol className="flex gap-1">
              {severity.earthquakeProgression.map((s) => (
                <li key={s.atSeconds} title={`00:${String(s.atSeconds).padStart(2, '0')} M${s.magnitude}`}
                  className={`flex-1 rounded px-1 py-1 text-center text-[10px] ${p.disaster!.magnitude >= s.magnitude ? 'bg-red-700 text-white' : 'bg-slate-800 text-slate-500'}`}>
                  {s.level}
                </li>
              ))}
            </ol>
            <div className="flex gap-2">
              <button className="btn-ghost flex-1" onClick={() => p.onFocus({ center: p.disaster!.epicenter, zoom: 8 })}>Focus</button>
              {p.mode === 'simulation' && <button className="btn-ghost flex-1" disabled={!!busy} onClick={() => run('reset', () => api('/api/simulation/reset', { token: p.token, body: {} }))}>Reset</button>}
              {p.mode === 'live' && <button className="btn-ghost flex-1" disabled={!!busy} onClick={() => run('end', () => api('/api/disaster/end', { token: p.token, body: {} }))}>End event</button>}
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <h2 className="panel-title">3 · Alert and call</h2>
        <textarea className="input mb-2 h-16 resize-none" value={message} onChange={(e) => setMessage(e.target.value)}
          placeholder="Optional custom message (blank sends the current earthquake alert)" />
        <div className="mb-2 flex items-center gap-2 text-xs text-slate-300">
          Voice:
          {(['both', 'en', 'ta'] as VoiceLang[]).map((v) => (
            <button key={v} onClick={() => p.onVoiceLang(v)} className={`rounded px-2 py-0.5 ${p.voiceLang === v ? 'bg-sky-700' : 'bg-slate-800'}`}>
              {v === 'both' ? 'EN + TA' : v.toUpperCase()}
            </button>
          ))}
          <label className="ml-auto flex items-center gap-1"><input type="checkbox" checked={p.speakOnLaptop} onChange={(e) => p.onSpeakOnLaptop(e.target.checked)} /> speak here</label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-primary" disabled={!!busy}
            onClick={() => run('alert', async () => { await api('/api/alerts', { token: p.token, body: { message: message || undefined } }); setNote('Alert pushed to registered devices.'); setMessage(''); })}>
            Push + voice alert
          </button>
          <button className="btn-ghost" disabled={!!busy}
            onClick={() => { if (confirm('Place voice calls to the 3 designated numbers?')) run('calls', () => api('/api/calls', { token: p.token, body: {} })); }}>
            {busy === 'calls' ? 'Calling…' : 'Call 3 numbers'}
          </button>
        </div>
        {p.callResults && (
          <ul className="mt-2 space-y-0.5 text-xs">
            {p.callResults.map((c) => <li key={c.to} className={c.ok ? 'text-emerald-400' : 'text-red-400'}>{c.ok ? '✓' : '✗'} {c.to} via {c.provider}{c.error ? `: ${c.error}` : ''}</li>)}
          </ul>
        )}
      </section>

      {error && <p className="rounded-lg bg-red-950 px-3 py-2 text-sm text-red-300">{error}</p>}
      {note && <p className="rounded-lg bg-emerald-950 px-3 py-2 text-sm text-emerald-300">{note}</p>}
    </div>
  );
}
