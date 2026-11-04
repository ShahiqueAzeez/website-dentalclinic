import { useState } from 'react';
import { api } from '../lib/api';

export interface Session { token: string; user: { id: string; name: string; role: string; phone: string } }

export function Login({ onLogin }: { onLogin: (s: Session) => void }) {
  const [phone, setPhone] = useState('+919000000001');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const s = await api<Session>('/api/auth/login', { body: { phone, password } });
      if (s.user.role !== 'authority') throw new Error('The dashboard is for Disaster Monitoring Authority accounts');
      onLogin(s);
    } catch (err) {
      setError((err as Error).message);
    } finally { setBusy(false); }
  }

  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <form onSubmit={submit} className="panel w-full max-w-sm space-y-4">
        <div>
          <h1 className="text-lg font-semibold">Disaster Monitoring Authority</h1>
          <p className="text-sm text-slate-400">Sign in to the command dashboard.</p>
        </div>
        <label className="block text-sm">
          <span className="mb-1 block text-slate-300">Phone</span>
          <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="username" />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-slate-300">Password</span>
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {error && <p className="rounded-lg bg-red-950 px-3 py-2 text-sm text-red-300">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="text-xs text-slate-500">Demo authority: +919000000001 with DEMO_PASSWORD from the backend .env.</p>
      </form>
    </div>
  );
}
