'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useReport, useU } from '@/components/report-context';
import { Head, Pager, PAGE_N, Table, Thumb, epName } from '@/components/ui';
import { mmss, num, pct, plural } from '@/lib/scoring/core';

const FLAGS = ['blurry', 'dark', 'overexposed', 'dropped frames'];
function Quality() {
  const u = useU();
  const { all } = useReport(), sp = useSearchParams(), router = useRouter(), f = sp.get('f') || '';
  const [page, setPage] = useState(1);
  const flagged = all.filter((e) => e.q.flags.length);
  const rows = (f ? flagged.filter((e) => e.q.flags.includes(f)) : flagged).slice().sort((a, b) => b.q.flags.length - a.q.flags.length || b.dur - a.dur);
  return (
    <>
      <Head title="Quality" sub={`${plural(flagged.length, 'episode')} of ${num(all.length)} have a stretch worth checking. Flags do not change the score.`} />
      <div className="row"><button className={`chip ${!f ? 'on' : ''}`} onClick={() => router.replace('?')}>All flagged {flagged.length}</button>{FLAGS.map((k) => <button key={k} className={`chip ${f === k ? 'on' : ''}`} onClick={() => { setPage(1); router.replace(`?f=${encodeURIComponent(k)}`); }}>{k} {flagged.filter((e) => e.q.flags.includes(k)).length}</button>)}</div>
      <Pager total={rows.length} page={page} setPage={setPage} />
      <Table rowKey={(e) => e.id} rows={rows.slice((page - 1) * PAGE_N, page * PAGE_N)} href={(e) => u(`episodes/${encodeURIComponent(e.id)}`)} cols={[
        { h: '', f: (e) => <Thumb e={e} w={84} /> }, { h: 'Episode', f: (e) => <><b>{epName(e)}</b><div className="sid">{e.lead}</div></> },
        { h: 'Length', num: true, f: (e) => mmss(e.dur) }, { h: 'Flags', f: (e) => e.q.flags.map((x) => <span key={x} className="chip warn">{x}</span>) },
        { h: 'Blurry', num: true, f: (e) => pct(e.q.blur) }, { h: 'Frames missing', num: true, f: (e) => `${(100 * e.q.dropped).toFixed(1)}%` },
      ]} />
    </>
  );
}
export default function Page() { return <Suspense><Quality /></Suspense>; }
