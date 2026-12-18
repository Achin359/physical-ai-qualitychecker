'use client';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/client';

function Login() {
  const router = useRouter(), next = useSearchParams().get('next') || '/';
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  return (
    <div className="wrap" style={{ maxWidth: 380, marginTop: '12vh' }}>
      <h1>Score Calculator</h1><p className="muted">Sign in to continue.</p>
      <form className="card" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(''); try { await api('/api/auth/login', { body: { email, password } }); router.push(next); router.refresh(); } catch (x) { setErr((x as Error).message); setBusy(false); } }}>
        <label className="f" style={{ width: '100%' }}>Email<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label className="f" style={{ width: '100%', marginTop: 10 }}>Password<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        <button className="btn primary" style={{ marginTop: 14 }} disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {err && <p className="hint err">{err}</p>}
      </form>
    </div>
  );
}
export default function Page() { return <Suspense><Login /></Suspense>; }
