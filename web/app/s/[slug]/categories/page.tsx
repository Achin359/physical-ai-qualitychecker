'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { Categories } from '@shared/api';
import { fmtH, num, pct } from '@shared/format';
import { useU, useView } from '@/components/report';
import { Banners, Head, Loading, Pager, Table } from '@/components/ui';

const DIMS: [string, string][] = [['l1', 'Environment'], ['l2', 'Location'], ['l3', 'Scene label'], ['skill', 'Skill group'], ['job', 'Job family'], ['diff', "Difficulty (buyer's grading)"]];

export default function CategoriesPage() {
  const u = useU();
  const [dim, setDim] = useState('l1'), [page, setPage] = useState(1);
  const { data: V, error } = useView<Categories>('categories', { dim, page });
  return (
    <>
      <Head title="Categories" sub="The set by the buyer's labels, against their golden targets and caps. Shares count episodes, which is how the buyer measures them. Red means over a cap: the 'pull' is how many episodes to drop to get under it." />
      <div className="row">{DIMS.map(([d, n]) => <button key={d} className={`chip ${d === dim ? 'on' : ''}`} onClick={() => { setDim(d); setPage(1); }}>{n}</button>)}</div>
      {!V ? <Loading error={error} /> : <>
        <Banners scope={V.scope} />
        {dim === 'l1' && <p className="hint">Top five {pct(V.conc.top5)} (cap {V.caps.top5_max}%), top ten {pct(V.conc.top10)} (cap {V.caps.top10_max}%), {num(V.conc.labels)} environments present (at least {V.caps.min_envs} asked for).</p>}
        {dim === 'diff' && <p className="hint">The buyer treats {Object.entries(V.caps.difficulty).map(([k, v]) => `${v}% ${k.toLowerCase()}`).join(' / ')} as a minimum bar.</p>}
        <Pager total={V.total} page={page} setPage={setPage} />
        <Table rowKey={(c) => c.key} rows={V.rows} empty="Nothing labelled here." cols={[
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
      </>}
    </>
  );
}
