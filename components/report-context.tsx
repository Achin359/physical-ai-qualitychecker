'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, ls, lsSet, track } from '@/lib/client';
import { comboGrouping, groupScenes, ruleGrouping, type Combo, type Grouping } from '@/lib/scoring/core';
import { ALL_MASK, type BuyerConfig, type Episode, type Ledger, type LeadStatus, type RuleStats } from '@/lib/scoring/types';
import type { Session } from '@/lib/auth';

type Report = { ready: true; slug: string; name: string; version: number; built_at: string; config: BuyerConfig; rules: Record<string, RuleStats>; versions: any[]; dataset: Record<string, number>; episodes: Episode[] };
type LedgerX = Ledger & { summary: Record<string, number> };

export type ReportCtx = {
  slug: string; user: Session | null; report: Report; cfg: BuyerConfig; all: Episode[]; byId: Map<string, Episode>;
  ledger: LedgerX; reloadLedger: () => Promise<void>; reloadReport: () => Promise<void>;
  rule: number; setRule: (k: number) => void; mask: number; setMask: (m: number) => void; comboBusy: boolean; comboMsg: string;
  g: Grouping; gBuyer: Grouping; stats: RuleStats; custOK: boolean;
  leadStatus: (l: string) => LeadStatus; pool: Set<string> | null; scope: Set<string> | null; setScope: (ids: Set<string> | null) => void;
  eps: Episode[]; hours: number; scenes: ReturnType<typeof groupScenes>;
  sel: Set<string>; setSel: (ids: Set<string>, from: string) => void; selFrom: string;
};

const Ctx = createContext<ReportCtx | null>(null);
export const useReport = () => { const c = useContext(Ctx); if (!c) throw new Error('no report'); return c; };
// absolute links inside a submission: u('plan') -> /s/<slug>/plan
export const useU = () => { const { slug } = useReport(); return (p: string) => `/s/${slug}/${p}`; };

export function ReportProvider({ slug, children }: { slug: string; children: React.ReactNode }) {
  const [report, setReport] = useState<Report | null>(null);
  const [notReady, setNotReady] = useState<{ name: string } | null>(null);
  const [ledger, setLedger] = useState<LedgerX | null>(null);
  const [user, setUser] = useState<Session | null>(null);
  const [error, setError] = useState('');
  const [rule, setRuleS] = useState(3);
  const [mask, setMaskS] = useState(ALL_MASK);
  const [combo, setCombo] = useState<Combo | null>(null);
  const [comboBusy, setComboBusy] = useState(false);
  const [comboMsg, setComboMsg] = useState('');
  const [scope, setScopeS] = useState<Set<string> | null>(null);
  const [sel, setSelS] = useState<Set<string> | null>(null);
  const [selFrom, setSelFrom] = useState('select');

  const reloadReport = useCallback(async () => {
    try {
      const r = await api<Report | { ready: false; name: string }>(`/api/subs/${slug}/report`);
      if (!r.ready) { setNotReady({ name: r.name }); return; }
      setNotReady(null); setReport(r);
    } catch (e) { setError((e as Error).message); }
  }, [slug]);
  const reloadLedger = useCallback(async () => { setLedger(await api<LedgerX>(`/api/subs/${slug}/leads`)); }, [slug]);

  useEffect(() => {
    setRuleS(ls('dr-rule', 3)); setMaskS(ls('dr-mask', ALL_MASK));
    const sc = ls<string[] | null>(`dr-scope-${slug}`, null); if (sc?.length) setScopeS(new Set(sc));
    api<{ user: Session }>('/api/auth/me').then((d) => setUser(d.user)).catch(() => {});
    reloadReport(); reloadLedger().catch((e) => setError(e.message));
  }, [slug, reloadReport, reloadLedger]);

  // a custom set of things is grouped on the server
  useEffect(() => {
    if (!report || mask === ALL_MASK) { setCombo(null); return; }
    const n = [0, 1, 2, 3, 4, 5].filter((i) => mask & (1 << i)).length, k = Math.min(rule, n);
    setComboBusy(true); setComboMsg('');
    api<Combo>(`/api/subs/${slug}/combo?mask=${mask}&k=${k}`).then(setCombo).catch((e) => setComboMsg(e.message)).finally(() => setComboBusy(false));
  }, [report, mask, rule, slug]);

  const all = report?.episodes || [];
  const byId = useMemo(() => new Map(all.map((e) => [e.id, e])), [all]);
  const leadStatus = useCallback((l: string): LeadStatus => { const d = ledger?.decisions[l]; return d ? d.status : ledger?.carried[l] ? 'hold' : 'new'; }, [ledger]);
  const pool = useMemo(() => {
    if (!ledger?.submissions.length) return null;
    const s = new Set(all.filter((e) => leadStatus(e.lead) !== 'submitted').map((e) => e.id));
    return s.size < all.length ? s : null;
  }, [all, ledger, leadStatus]);
  const base = useMemo(() => (pool ? all.filter((e) => pool.has(e.id)) : all), [all, pool]);
  const eps = useMemo(() => (scope ? all.filter((e) => scope.has(e.id)) : base), [all, base, scope]);
  const g = useMemo(() => (combo && mask !== ALL_MASK ? comboGrouping(combo) : ruleGrouping(rule)), [combo, mask, rule]);
  const gBuyer = useMemo(() => ruleGrouping(report?.config.rule || 3), [report]);
  const scenes = useMemo(() => groupScenes(eps, g), [eps, g]);

  // the shared selection: from the hub when saved, else the whole pool
  useEffect(() => {
    if (!report || !ledger || sel) return;
    const saved = ledger.selection?.ids?.filter((i) => byId.has(i) && (!pool || pool.has(i)));
    setSelS(new Set(saved?.length ? saved : base.map((e) => e.id))); if (ledger.selection) setSelFrom(ledger.selection.from);
  }, [report, ledger, sel, byId, pool, base]);
  const saveT = useRef<ReturnType<typeof setTimeout>>(undefined);
  const setSel = useCallback((ids: Set<string>, from: string) => {
    setSelS(new Set(ids)); setSelFrom(from);
    clearTimeout(saveT.current);
    saveT.current = setTimeout(() => { api(`/api/subs/${slug}/selection`, { body: { ids: [...ids], from } }).then(() => reloadLedger()).catch(() => {}); }, 1200);
  }, [slug, reloadLedger]);

  if (error) return <div className="wrap"><div className="card err">Could not load the report: {error}</div></div>;
  if (notReady) return <div className="wrap"><h1>{notReady.name}</h1><p className="muted">The first run has not published a report yet.</p><WaitingCard slug={slug} onDone={reloadReport} /></div>;
  if (!report || !ledger || !sel) return <div className="wrap"><p className="muted">Loading the report…</p></div>;

  const stats = combo && mask !== ALL_MASK ? combo.stats : report.rules[String(rule)];
  const value: ReportCtx = {
    slug, user, report, cfg: report.config, all, byId, ledger, reloadLedger, reloadReport,
    rule, setRule: (k) => { setRuleS(k); lsSet('dr-rule', k); track('Report action', { Action: 'Set rule', k }); },
    mask, setMask: (m) => { setMaskS(m); lsSet('dr-mask', m); track('Report action', { Action: 'Set things that count', mask: m }); },
    comboBusy, comboMsg, g, gBuyer, stats, custOK: mask === ALL_MASK,
    leadStatus, pool, scope, setScope: (ids) => { setScopeS(ids); lsSet(`dr-scope-${slug}`, ids ? [...ids] : null); },
    eps, hours: eps.reduce((a, e) => a + e.dur, 0) / 3600, scenes, sel, setSel, selFrom,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

import { UpdateCard } from './update-card';
function WaitingCard({ slug, onDone }: { slug: string; onDone: () => void }) { return <UpdateCard slug={slug} onPublished={onDone} />; }
