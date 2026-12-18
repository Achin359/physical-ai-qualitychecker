'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import type { Quality } from '@shared/api';
import { mmss, num, pct, plural } from '@shared/format';
import { useU, useView } from '@/components/report';
import { Head, Loading, Pager, Table, Thumb } from '@/components/ui';

function QualityList() {
  const u = useU(), sp = useSearchParams(), router = useRouter(), f = sp.get('f') || '';
  const [page, setPage] = useState(1);
  const { data: V, error } = useView<Quality>('quality', { f, page });
  return (
    <>
      <Head title="Quality" sub={V ? `${plural(V.flagged, 'episode')} of ${num(V.total)} have a stretch worth checking. Flags do not change the score; they tell you what to look at before sending.` : 'Footage worth a look before sending.'} />
      {!V ? <Loading error={error} /> : <>
        <div className="row"><button className={`chip ${!f ? 'on' : ''}`} onClick={() => { setPage(1); router.replace('?'); }}>All flagged {V.flagged}</button>{V.counts.map((c) => <button key={c.flag} className={`chip ${f === c.flag ? 'on' : ''}`} onClick={() => { setPage(1); router.replace(`?f=${encodeURIComponent(c.flag)}`); }}>{c.flag} {c.n}</button>)}</div>
        <Pager total={V.match} page={page} setPage={setPage} />
        <Table rowKey={(e) => e.id} rows={V.rows} href={(e) => u(`episodes/${encodeURIComponent(e.id)}`)} empty="Nothing flagged." cols={[
          { h: '', f: (e) => <Thumb e={e} w={84} /> }, { h: 'Episode', f: (e) => <><b>{e.name}</b><div className="sid">{e.lead}</div></> },
          { h: 'Length', num: true, f: (e) => mmss(e.dur) }, { h: 'Flags', f: (e) => e.flags.map((x) => <span key={x} className="chip warn">{x}</span>) },
          { h: 'Blurry', num: true, f: (e) => pct(V.detail[e.id]?.blur ?? 0) }, { h: 'Frames missing', num: true, f: (e) => `${(100 * (V.detail[e.id]?.dropped ?? 0)).toFixed(1)}%` },
        ]} />
      </>}
    </>
  );
}
export default function Page() { return <Suspense><QualityList /></Suspense>; }
