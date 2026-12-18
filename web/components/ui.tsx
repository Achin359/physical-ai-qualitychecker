'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { EpRow, ScopeInfo } from '@shared/api';
import { ALL_MASK, num, PAGE_N, PARAM_LABEL, PARAMS, fmtH } from '@shared/format';
import { useReport, useU } from './report';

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

export function Kpi({ title, big, small, children, className = '' }: { title: React.ReactNode; big: React.ReactNode; small?: string; children?: React.ReactNode; className?: string }) {
  return <div className={`card kpi ${className}`}><span className="eyebrow">{title}</span><b>{big}{small && <small>{small}</small>}</b>{children}</div>;
}

export function BarRow({ label, share, val, href, warn }: { label: string; share: number; val: string; href?: string; warn?: boolean }) {
  const inner = <><span className="lbl" title={label}>{label}</span><div className={`track ${warn ? 'warn' : ''}`}><i style={{ width: `${Math.max(0, Math.min(100, 100 * share)).toFixed(1)}%` }} /></div><span className="val">{val}</span></>;
  return href ? <Link className="barrow" href={href}>{inner}</Link> : <div className="barrow">{inner}</div>;
}

export type Col<T> = { h: React.ReactNode; num?: boolean; f: (r: T) => React.ReactNode; hide?: boolean };
export function Table<T>({ cols, rows, href, rowKey, empty }: { cols: Col<T>[]; rows: T[]; href?: (r: T) => string; rowKey: (r: T) => string | number; empty?: string }) {
  const router = useRouter();
  const c = cols.filter((x) => !x.hide);
  if (!rows.length && empty) return <p className="hint">{empty}</p>;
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

// placeholder still: a tile coloured by the workspace, so look-alikes look alike
export function Thumb({ e, w = 96 }: { e: EpRow; w?: number }) {
  return <span className="thumb" title={e.ws} style={{ width: w, height: Math.round(w * 0.5625), background: `linear-gradient(135deg, hsl(${e.tile[0]} 45% 38%), hsl(${e.tile[1]} 45% 26%))` }}><span>{e.wk.slice(0, 18)}</span></span>;
}

export function StatusChip({ e }: { e: EpRow }) {
  return <span className={`chip ${e.status === 'submitted' ? 'off' : e.status === 'hold' ? 'warn' : 'ok'}`} title={e.status_tip}>{e.status === 'submitted' ? 'Submitted' : e.status === 'hold' ? 'On hold' : 'New'}{e.seen_before ? ' · seen before' : ''}</span>;
}

// a word with a short explanation on hover, for the terms people ask about
const GLOSSARY: Record<string, string> = {
  lead: 'One recording session. A lead can hold several episodes (segments); leads are submitted or held whole.',
  scene: 'Episodes that show the same work in the same place. The buyer counts a scene once, however many times it was filmed.',
  repeat: 'An episode of a scene that is already in the set. Only the longest episode of each scene counts towards diversity.',
  pool: 'Everything not submitted yet: the leads you can still choose from for the next submission.',
  band: 'How far the estimate can be off. The line has missed each scored delivery by at most this much when that delivery was left out of the fit.',
  share: 'The hours left if each scene kept only its longest episode, as a share of all hours. Higher means fewer repeats.',
  rule: 'How strict "same scene" is: two episodes are different scenes when at least this many of the six things differ.',
  model: 'The line that turns the share into the buyer\'s visual-diversity score. Several versions are kept; one is in use.',
};
export function Term({ t, children }: { t: keyof typeof GLOSSARY; children?: React.ReactNode }) {
  return <span className="term" title={GLOSSARY[t]}>{children ?? t}</span>;
}

export function RulePicker({ compact = false }: { compact?: boolean }) {
  const { k, setK, mask, setMask, meta } = useReport();
  const n = [0, 1, 2, 3, 4, 5].filter((i) => mask & (1 << i)).length, isDef = mask === ALL_MASK && k === meta.rule_default;
  const body = (
    <div className="rule" aria-label="Scene rule">
      <span className="muted">Two episodes are different <Term t="scene">scenes</Term> when at least</span>
      <span className="seg">{Array.from({ length: n }, (_, i) => i + 1).map((x) => { const r = meta.rules.find((y) => y.k === x); return (
        <button key={x} className={x === Math.min(k, n) ? 'on' : ''} aria-pressed={x === k}
          title={mask === ALL_MASK && r ? `${num(r.scenes)} scenes, internal score ${r.score.toFixed(2)} / 10` : ''}
          onClick={() => setK(x)}>{x}</button>); })}</span>
      <span className="muted">of these differ:</span>
      {PARAMS.map((p, i) => { const on = !!(mask & (1 << i)); return (
        <label key={p} className={`thing ${on ? 'on' : ''}`}><input type="checkbox" checked={on} disabled={on && n === 1}
          onChange={() => { const m = on ? mask & ~(1 << i) : mask | (1 << i); if (m) { setMask(m); if (k > [0, 1, 2, 3, 4, 5].filter((j) => m & (1 << j)).length) setK(1); } }} />{PARAM_LABEL[p]}</label>); })}
      {!isDef && <button className="btn sm" onClick={() => { setMask(ALL_MASK); setK(meta.rule_default); }}>Back to the buyer-matched rule (all six, at least {meta.rule_default})</button>}
    </div>
  );
  if (!compact) return body;
  return <details className="advanced" open={!isDef}><summary>{isDef ? `Advanced: how strict "same scene" is (buyer-matched rule in use)` : `Custom rule in use: at least ${k} of ${n} differ`}</summary>{body}</details>;
}

export function Banners({ scope }: { scope?: ScopeInfo | null }) {
  const u = useU();
  const R = useReport();
  if (!scope) return null;
  return <>
    {scope.scoped && <Card className="banner"><div className="row" style={{ justifyContent: 'space-between' }}><span><b>Scored on your saved selection:</b> {num(scope.leads)} leads · {fmtH(scope.hours)}. Every page computes inside it.</span><button className="btn sm" onClick={() => R.setScope(false)}>Score the whole pool again</button></div></Card>}
    {scope.pool && !scope.scoped && <Card className="banner"><b>Pool for the next submission:</b> {num(scope.pool_leads)} leads · {fmtH(scope.pool_hours)} ({num(scope.hold)} on hold, {num(scope.new)} new). {num(scope.submitted)} submitted leads are left out of the scores. <Link className="link" href={u('leads')}>Leads ›</Link></Card>}
  </>;
}

export function Loading({ error, what = 'Working it out…' }: { error?: string; what?: string }) {
  return error ? <div className="card err">{error}</div> : <p className="muted">{what}</p>;
}

// a CSV built by the API for the current view
export function CsvLink({ kind, extra = {}, children, className = 'btn sm' }: { kind: string; extra?: Record<string, string | number>; children: React.ReactNode; className?: string }) {
  const R = useReport();
  return <a className={className} href={`/api/subs/${R.slug}/export/${kind}?${R.qs(extra)}`} download>{children}</a>;
}
