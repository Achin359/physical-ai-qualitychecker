'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PARAMS, type Episode } from '@/lib/scoring/types';
import { hash01 } from '@/lib/scoring/cluster';
import { num } from '@/lib/scoring/core';
import { useReport, useU } from './report-context';

export const PL: Record<string, string> = { workspace: 'Workspace', layout: 'Layout', objects: 'Objects', tools: 'Tools', materials: 'Materials', workflow: 'Workflow' };
export const PAGE_N = 100;

export function Head({ title, sub, eyebrow, back, actions }: { title: string; sub?: React.ReactNode; eyebrow?: React.ReactNode; back?: [string, string]; actions?: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 12 }}>
      {back && <Link className="link" href={back[0]}>‹ {back[1]}</Link>}
      {eyebrow && <div className="eyebrow" style={{ marginTop: 8 }}>{eyebrow}</div>}
      <div className="row" style={{ justifyContent: 'space-between' }}><h1>{title}</h1>{actions}</div>
      {sub && <p className="muted" style={{ margin: 0 }}>{sub}</p>}
    </div>
  );
}

export const Card = ({ children, className = '', style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) => <div className={`card ${className}`} style={style}>{children}</div>;

export function Kpi({ title, big, small, children, className = '' }: { title: string; big: React.ReactNode; small?: string; children?: React.ReactNode; className?: string }) {
  return <div className={`card kpi ${className}`}><span className="eyebrow">{title}</span><b>{big}{small && <small>{small}</small>}</b>{children}</div>;
}

export function BarRow({ label, share, val, href, warn }: { label: string; share: number; val: string; href?: string; warn?: boolean }) {
  const inner = <><span className="lbl" title={label}>{label}</span><div className={`track ${warn ? 'warn' : ''}`}><i style={{ width: `${Math.max(0, Math.min(100, 100 * share)).toFixed(1)}%` }} /></div><span className="val">{val}</span></>;
  return href ? <Link className="barrow" href={href}>{inner}</Link> : <div className="barrow">{inner}</div>;
}

export type Col<T> = { h: string; num?: boolean; f: (r: T) => React.ReactNode; hide?: boolean };
export function Table<T>({ cols, rows, href, rowKey }: { cols: Col<T>[]; rows: T[]; href?: (r: T) => string; rowKey: (r: T) => string | number }) {
  const router = useRouter();
  const c = cols.filter((x) => !x.hide);
  return (
    <div className="tablewrap"><table>
      <thead><tr>{c.map((x, i) => <th key={i} className={x.num ? 'num' : ''}>{x.h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={rowKey(r)} className={href ? 'click' : ''} tabIndex={href ? 0 : undefined}
          onClick={href ? (e) => { if (!(e.target as HTMLElement).closest('a,button,input,label')) router.push(href(r)); } : undefined}
          onKeyDown={href ? (e) => { if (e.key === 'Enter') router.push(href(r)); } : undefined}>
          {c.map((x, i) => <td key={i} className={x.num ? 'num' : ''}>{x.f(r)}</td>)}
        </tr>))}</tbody>
    </table></div>
  );
}

export function Pager({ total, page, setPage }: { total: number; page: number; setPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_N));
  if (pages <= 1) return null;
  return (
    <div className="row" style={{ margin: '8px 0' }}>
      <span className="muted">{num((page - 1) * PAGE_N + 1)}–{num(Math.min(total, page * PAGE_N))} of {num(total)}</span>
      {page > 1 && <button className="btn sm" onClick={() => setPage(page - 1)}>‹ Previous</button>}
      {page < pages && <button className="btn sm" onClick={() => setPage(page + 1)}>Next ›</button>}
    </div>
  );
}

// the mock has no stills: a tile coloured by the workspace, so look-alikes look alike
export function Thumb({ e, w = 96 }: { e: Episode; w?: number }) {
  const h1 = Math.floor(hash01(e.card.workspace || e.l3) * 360), h2 = Math.floor(hash01(e.card.work_kind || e.l2) * 360);
  return <span className="thumb" title={e.card.workspace} style={{ width: w, height: Math.round(w * 0.5625), background: `linear-gradient(135deg, hsl(${h1} 45% 38%), hsl(${h2} 45% 26%))` }}><span>{(e.card.work_kind || '').slice(0, 18)}</span></span>;
}

export function StatusChip({ lead }: { lead: string }) {
  const { leadStatus, ledger } = useReport();
  const st = leadStatus(lead), c = ledger.carried[lead];
  const n = ledger.decisions[lead]?.n, sub = ledger.submissions.find((s) => s.n === n);
  const tip = st === 'submitted' ? `Submitted in ${sub?.name || 'a submission'}` : st === 'hold' ? (c ? `Evaluated before, in ${c.from}` : 'Evaluated, not submitted yet') : 'New since the last submission';
  return <span className={`chip ${st === 'submitted' ? 'off' : st === 'hold' ? 'warn' : 'ok'}`} title={tip}>{st === 'submitted' ? 'Submitted' : st === 'hold' ? 'On hold' : 'New'}{c ? ' · seen before' : ''}</span>;
}

export const epName = (e: Episode) => { const t = e.card.work_kind || e.l3 || 'Episode'; return t[0].toUpperCase() + t.slice(1); };

export function RulePicker() {
  const { rule, setRule, mask, setMask, comboBusy, comboMsg, report } = useReport();
  const ticked = [0, 1, 2, 3, 4, 5].filter((i) => mask & (1 << i)), n = ticked.length, isDef = mask === 63 && rule === report.config.rule;
  return (
    <div className="rule" aria-label="Scene rule">
      <span className="muted">Different scenes when at least</span>
      <span className="seg">{Array.from({ length: n }, (_, i) => i + 1).map((k) => (
        <button key={k} className={k === Math.min(rule, n) ? 'on' : ''} aria-pressed={k === rule} disabled={comboBusy}
          title={mask === 63 && report.rules[k] ? `Score ${report.rules[k].score.toFixed(2)} / 10, ${num(report.rules[k].scenes)} scenes` : ''}
          onClick={() => setRule(k)}>{k}</button>))}</span>
      <span className="muted">of the ticked things differ:</span>
      {PARAMS.map((p, i) => { const on = !!(mask & (1 << i)); return (
        <label key={p} className={`thing ${on ? 'on' : ''}`}><input type="checkbox" checked={on} disabled={on && n === 1}
          onChange={() => { const m = on ? mask & ~(1 << i) : mask | (1 << i); if (m) { setMask(m); if (rule > [0, 1, 2, 3, 4, 5].filter((j) => m & (1 << j)).length) setRule(1); } }} />{PL[p]}</label>); })}
      {!isDef && <button className="btn sm" onClick={() => { setMask(63); setRule(report.config.rule); }}>Back to the scored rule (all six, at least {report.config.rule})</button>}
      {comboBusy && <span className="hint">Grouping with these things…</span>}
      {comboMsg && <span className="hint err">{comboMsg}</span>}
    </div>
  );
}

export function Banners() {
  const u = useU();
  const { scope, setScope, pool, ledger, eps, hours } = useReport();
  return <>
    {scope && <Card className="banner"><div className="row" style={{ justifyContent: 'space-between' }}><span><b>Scored on your selection:</b> {num(new Set(eps.map((e) => e.lead)).size)} leads · {hours.toFixed(0)} h. Every tab computes inside it.</span><button className="btn sm" onClick={() => setScope(null)}>Score the whole pool again</button></div></Card>}
    {pool && !scope && <Card className="banner"><b>Pool for the next submission:</b> {num(ledger.summary.pool)} leads · {Math.round(ledger.summary.pool_hours)} h ({num(ledger.summary.hold)} on hold, {num(ledger.summary.new)} new). {num(ledger.summary.submitted)} submitted leads are left out of the scores. <Link className="link" href={u('leads')}>Leads ›</Link></Card>}
  </>;
}
