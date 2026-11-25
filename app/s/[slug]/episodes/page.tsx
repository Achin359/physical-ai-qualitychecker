'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useDeferredValue, useMemo, useState } from 'react';
import { useReport, useU } from '@/components/report-context';
import { Head, Pager, PAGE_N, StatusChip, Table, Thumb, epName } from '@/components/ui';
import { fmtH, mmss, num } from '@/lib/scoring/core';

function Episodes() {
  const u = useU();
  const { all, scenes, g } = useReport(), router = useRouter(), sp = useSearchParams();
  const [q, setQ] = useState(sp.get('q') || ''), dq = useDeferredValue(q), [page, setPage] = useState(1);
  const hay = useMemo(() => all.map((e) => [e.id, e.lead, e.uuid, e.card.work_kind, e.card.workspace, e.l1, e.l2, e.l3, e.skill, e.job, e.diff, e.op, e.task].join(' ').toLowerCase()), [all]);
  const rows = useMemo(() => { const terms = dq.trim().toLowerCase().split(/\s+/).filter(Boolean); return terms.length ? all.filter((_, i) => terms.every((t) => hay[i].includes(t))) : all; }, [all, hay, dq]);
  return (
    <>
      <Head title="Episodes" sub={`${num(all.length)} episodes. Search by what is in them, the place, the task, or an id.`} />
      <div className="row"><input style={{ flex: 1 }} value={q} placeholder="Search, for example: soldering kitchen" aria-label="Search episodes" onChange={(e) => { setQ(e.target.value); setPage(1); router.replace(`?q=${encodeURIComponent(e.target.value)}`); }} /><span className="muted">{num(rows.length)} episodes · {fmtH(rows.reduce((a, e) => a + e.dur, 0) / 3600)}</span></div>
      <Pager total={rows.length} page={page} setPage={setPage} />
      <Table rowKey={(e) => e.id} rows={rows.slice((page - 1) * PAGE_N, page * PAGE_N)} href={(e) => u(`episodes/${encodeURIComponent(e.id)}`)} cols={[
        { h: '', f: (e) => <Thumb e={e} w={84} /> },
        { h: 'Episode', f: (e) => <><b>{epName(e)}</b><div className="sid">{e.uuid}</div></> },
        { h: 'Workspace', f: (e) => e.card.workspace },
        { h: 'Length', num: true, f: (e) => mmss(e.dur) },
        { h: 'Lead', f: (e) => <span className="sid">{e.lead}</span> },
        { h: 'Status', f: (e) => <StatusChip lead={e.lead} /> },
        { h: 'Scene', num: true, f: (e) => { const s = scenes.byId.get(g.scene(e)); return s ? <>{s.n} <span className="muted">({s.eps.length})</span></> : <span className="muted">–</span>; } },
      ]} />
    </>
  );
}
export default function Page() { return <Suspense><Episodes /></Suspense>; }
