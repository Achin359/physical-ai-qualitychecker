'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useDeferredValue, useState } from 'react';
import type { Episodes } from '@shared/api';
import { fmtH, mmss, num } from '@shared/format';
import { useU, useView } from '@/components/report';
import { Head, Loading, Pager, StatusChip, Table, Thumb } from '@/components/ui';

function EpisodesList() {
  const u = useU(), router = useRouter(), sp = useSearchParams();
  const [q, setQ] = useState(sp.get('q') || ''), dq = useDeferredValue(q), [page, setPage] = useState(1);
  const { data: V, error } = useView<Episodes>('episodes', { q: dq, page });
  return (
    <>
      <Head title="Episodes" sub={`${V ? num(V.total) : '…'} episodes. Search by what is in them, the place, the task, the operator or an id.`} />
      <div className="row"><input style={{ flex: 1 }} value={q} placeholder="Search, for example: soldering kitchen" aria-label="Search episodes" onChange={(e) => { setQ(e.target.value); setPage(1); router.replace(`?q=${encodeURIComponent(e.target.value)}`); }} />{V && <span className="muted">{num(V.match)} episodes · {fmtH(V.hours)}</span>}</div>
      {!V ? <Loading error={error} /> : <>
        <Pager total={V.match} page={page} setPage={setPage} />
        <Table rowKey={(e) => e.id} rows={V.rows} href={(e) => u(`episodes/${encodeURIComponent(e.id)}`)} empty="No episode matches." cols={[
          { h: '', f: (e) => <Thumb e={e} w={84} /> },
          { h: 'Episode', f: (e) => <><b>{e.name}</b><div className="sid">{e.uuid}</div></> },
          { h: 'Workspace', f: (e) => e.ws },
          { h: 'Length', num: true, f: (e) => mmss(e.dur) },
          { h: 'Lead', f: (e) => <span className="sid">{e.lead}</span> },
          { h: 'Status', f: (e) => <StatusChip e={e} /> },
          { h: 'Scene', num: true, f: (e) => (e.scene ? <>{e.scene.n} <span className="muted">({e.scene.size})</span></> : <span className="muted">–</span>) },
        ]} />
      </>}
    </>
  );
}
export default function Page() { return <Suspense><EpisodesList /></Suspense>; }
