'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, ls, lsSet } from '@/lib/client';
import { num } from '@/lib/scoring/core';

const TABS: [string, string][] = [['', 'Overview'], ['plan', 'Plan'], ['select', 'Select'], ['leads', 'Leads'], ['categories', 'Categories'], ['scenes', 'Scenes'], ['episodes', 'Episodes'], ['quality', 'Quality']];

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
      {slug && <nav className="tabs">{TABS.map(([k, v]) => <Link key={k} className={cur === k ? 'on' : ''} href={`/s/${slug}/${k}`}>{v}</Link>)}</nav>}
      <span className="spacer" />
      {hrs != null && <Link href="/usage" className="muted" title="Every hour of footage, counted once"><b style={{ color: 'var(--text)' }}>{num(Math.round(hrs))}</b> distinct hours processed</Link>}
      <button className="btn sm" onClick={() => { const t = theme === 'dark' ? 'light' : 'dark'; setTheme(t); lsSet('dr-theme', t); document.documentElement.dataset.theme = t; }}>{theme === 'dark' ? 'Light' : 'Dark'}</button>
      {user && <span className="muted">{user.name} · {user.role}</span>}
      {user && <button className="btn sm" onClick={async () => { await api('/api/auth/logout', { body: {} }); router.push('/login'); }}>Sign out</button>}
    </div></header>
  );
}
