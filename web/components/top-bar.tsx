'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, ls, lsSet } from '@/lib/client';
import { num } from '@shared/format';

// in the order people work: see the score, plan, pick, record; then the detail pages
const TABS: [string, string, string][] = [['', 'Overview', 'The score and the next step'], ['plan', 'Plan', 'What to remove or add to reach a target'], ['select', 'Select', 'Pick the leads to send and see every score'], ['leads', 'Leads', 'Record what was submitted; on hold; rescoring'], ['categories', 'Categories', 'Against the buyer\'s targets and caps'], ['scenes', 'Scenes', 'Episodes grouped by what they show'], ['episodes', 'Episodes', 'Search every episode'], ['quality', 'Quality', 'Footage worth checking'], ['method', 'Method', 'How it is scored, model versions']];

export function TopBar() {
  const path = usePathname(), router = useRouter();
  const [user, setUser] = useState<{ name: string; role: string } | null>(null);
  const [hrs, setHrs] = useState<number | null>(null);
  const [theme, setTheme] = useState('dark');
  useEffect(() => { const t = ls('dr-theme', 'dark'); setTheme(t); document.documentElement.dataset.theme = t; }, []);
  useEffect(() => {
    if (path === '/login') return;
    api('/api/auth/me').then((d) => setUser(d.user)).catch(() => setUser(null));
    const load = () => api('/api/usage').then((d) => setHrs(d.distinct_hours)).catch(() => {});
    load(); const t = setInterval(load, 600000); return () => clearInterval(t);
  }, [path]);
  if (path === '/login') return null;
  const m = path.match(/^\/s\/([^/]+)\/?([^/]*)/), slug = m?.[1], page = m?.[2] || '';
  const cur = page === 'scenes' || page === 'episodes' ? page : page;
  return (
    <header className="top"><div className="bar">
      <Link href="/" className="brand">Score Calculator</Link>
      {slug && <nav className="tabs">{TABS.map(([k, v, tip]) => <Link key={k} className={cur === k ? 'on' : ''} title={tip} href={`/s/${slug}/${k}`}>{v}</Link>)}</nav>}
      <span className="spacer" />
      {hrs != null && <Link href="/usage" className="muted" title="Every hour of footage, counted once"><b style={{ color: 'var(--text)' }}>{num(Math.round(hrs))}</b> distinct hours processed</Link>}
      <button className="btn sm" onClick={() => { const t = theme === 'dark' ? 'light' : 'dark'; setTheme(t); lsSet('dr-theme', t); document.documentElement.dataset.theme = t; }}>{theme === 'dark' ? 'Light' : 'Dark'}</button>
      {user && <span className="muted">{user.name} · {user.role}</span>}
      {user && <button className="btn sm" onClick={async () => { await api('/api/auth/logout', { body: {} }); router.push('/login'); }}>Sign out</button>}
    </div></header>
  );
}
