'use client';
// A submission's shared state in the browser: who is signed in, the report's basics, and the view settings
// (how strict "same scene" is, which things count, whether to score the saved selection). Every number on the
// pages comes from the API; this only remembers what to ask for.
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Meta } from '@shared/api';
import { ALL_MASK } from '@shared/format';
import { api, ls, lsSet, track } from '@/lib/client';
import { UpdateCard } from './update-card';

type Ready = Extract<Meta, { ready: true }>;
export type ReportCtx = {
  slug: string; meta: Ready; reloadMeta: () => void;
  k: number; setK: (k: number) => void; mask: number; setMask: (m: number) => void; scope: boolean; setScope: (on: boolean) => void;
  qs: (extra?: Record<string, string | number | undefined>) => string; // view settings as a query string
  rev: number; bump: () => void; // bumped after anything that changes the numbers (selection, submissions), so pages refetch
};

const Ctx = createContext<ReportCtx | null>(null);
export const useReport = () => { const c = useContext(Ctx); if (!c) throw new Error('no report'); return c; };
export const useU = () => { const { slug } = useReport(); return (p: string) => `/s/${slug}/${p}`; };

export function ReportProvider({ slug, children }: { slug: string; children: React.ReactNode }) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState('');
  const [k, setKs] = useState<number | null>(null);
  const [mask, setMaskS] = useState(ALL_MASK);
  const [scope, setScopeS] = useState(false);
  const [rev, setRev] = useState(0);

  const reloadMeta = useCallback(() => { api<Meta>(`/api/subs/${slug}`).then(setMeta).catch((e) => setError(e.message)); }, [slug]);
  useEffect(() => { setMaskS(ls('dr-mask', ALL_MASK)); setScopeS(ls(`dr-scope-${slug}`, false)); setKs(ls<number | null>('dr-rule', null)); reloadMeta(); }, [slug, reloadMeta]);

  if (error) return <div className="card err">Could not load the report: {error}</div>;
  if (!meta) return <p className="muted">Loading the report…</p>;
  if (!meta.ready) return <><h1>{meta.name}</h1><p className="muted">The first run has not published a report yet. It appears here as soon as scoring finishes.</p><UpdateCard slug={slug} onPublished={reloadMeta} /></>;

  const kk = k ?? meta.rule_default;
  const value: ReportCtx = {
    slug, meta, reloadMeta,
    k: kk, setK: (x) => { setKs(x); lsSet('dr-rule', x); track('Report action', { Action: 'Set rule', k: x }); },
    mask, setMask: (m) => { setMaskS(m); lsSet('dr-mask', m); track('Report action', { Action: 'Set things that count', mask: m }); },
    scope, setScope: (on) => { setScopeS(on); lsSet(`dr-scope-${slug}`, on); },
    qs: (extra = {}) => { const p = new URLSearchParams({ k: String(kk), mask: String(mask) }); if (scope) p.set('scope', 'sel'); Object.entries(extra).forEach(([a, b]) => b != null && b !== '' && p.set(a, String(b))); return p.toString(); },
    rev, bump: () => setRev((r) => r + 1),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// fetch a view of this submission with the current settings; refetches when they change
export function useView<T>(path: string, extra: Record<string, string | number | undefined> = {}) {
  const R = useReport();
  const q = R.qs(extra);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let live = true; setBusy(true); setError('');
    api<T>(`/api/subs/${R.slug}/${path}?${q}`).then((d) => { if (live) setData(d); }).catch((e) => { if (live) setError(e.message); }).finally(() => live && setBusy(false));
    return () => { live = false; };
  }, [R.slug, path, q, R.rev]);
  return { data, error, busy };
}
