'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useReport, useU } from '@/components/report-context';
import { Head, Pager, PAGE_N, Table } from '@/components/ui';
import { catStats, concentration, fmtH, num, pct, repeatsOf } from '@/lib/scoring/core';
import type { Dim } from '@/lib/scoring/types';

const DIMS: [Dim | 'diff', string][] = [['l1', 'Environment'], ['l2', 'Location'], ['l3', 'Scene label'], ['skill', 'Skill group'], ['job', 'Job family'], ['diff', "Difficulty (buyer's grading)"]];

export default function Categories() {
  const u = useU();
  const { cfg, eps, g } = useReport();
  const [dim, setDim] = useState<Dim | 'diff'>('l1'), [page, setPage] = useState(1);
  const reps = useMemo(() => new Set(repeatsOf(eps, g).map((r) => r.e.id)), [eps, g]);
  const rows = useMemo(() => catStats(cfg, eps, dim, reps), [cfg, eps, dim, reps]);
  const conc = concentration(catStats(cfg, eps, 'l1', reps));
  return (
    <>
      <Head title="Categories" sub="The set by the buyer's labels, against their golden targets and caps. Shares are by episode count, as the buyer measures them." />
      <div className="row">{DIMS.map(([d, n]) => <button key={d} className={`chip ${d === dim ? 'on' : ''}`} onClick={() => { setDim(d); setPage(1); }}>{n}</button>)}</div>
      {dim === 'l1' && <p className="hint">Top five {pct(conc.top5)} (cap {cfg.caps.top5_max}%), top ten {pct(conc.top10)} (cap {cfg.caps.top10_max}%), {num(conc.labels)} environments present (at least {cfg.caps.min_envs} asked for).</p>}
      {dim === 'diff' && <p className="hint">The buyer treats {Object.entries(cfg.caps.difficulty).map(([k, v]) => `${v}% ${k.toLowerCase()}`).join(' / ')} as a minimum bar.</p>}
      <Pager total={rows.length} page={page} setPage={setPage} />
      <Table rowKey={(c) => c.key} rows={rows.slice((page - 1) * PAGE_N, page * PAGE_N)} cols={[
        { h: DIMS.find(([d]) => d === dim)![1], f: (c) => (c.n ? <Link className="link" href={u(`episodes?q=${encodeURIComponent(c.label)}`)}><b>{c.label}</b></Link> : <span className="muted">{c.label}</span>) },
        { h: 'Episodes', num: true, f: (c) => num(c.n) },
        { h: 'Share', num: true, f: (c) => pct(c.share) },
        { h: 'Golden target', num: true, f: (c) => (c.target == null ? '–' : `${c.target}%`) },
        { h: 'vs target', num: true, f: (c) => { if (c.target == null) return ''; const d = 100 * c.share - c.target; return <span className={d > 0.5 ? 'over' : d < -0.5 ? 'under' : 'muted'}>{d > 0 ? '+' : ''}{d.toFixed(1)}</span>; } },
        { h: 'Cap', num: true, f: (c) => (c.cap == null ? '–' : <span className={c.over ? 'over' : ''}>{c.cap}%{c.over ? ` · pull ${num(c.pull)}` : ''}</span>) },
        { h: 'Hours', num: true, f: (c) => fmtH(c.hours) },
        { h: 'Repeats', num: true, f: (c) => (c.n ? <>{num(c.rep_n)} <span className="muted">({pct(c.rep_n / c.n)})</span></> : '') },
        { h: 'Repeat hours', num: true, f: (c) => (c.n ? fmtH(c.rep_hours) : '') },
      ]} />
    </>
  );
}
