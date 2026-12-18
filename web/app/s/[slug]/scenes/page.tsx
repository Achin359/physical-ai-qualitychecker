'use client';
import { useState } from 'react';
import type { Scenes } from '@shared/api';
import { fmtH, num, pct, plural } from '@shared/format';
import { useU, useView } from '@/components/report';
import { Banners, Card, Head, Loading, Pager, RulePicker, Table, Term, Thumb } from '@/components/ui';

export default function ScenesPage() {
  const u = useU();
  const [page, setPage] = useState(1);
  const { data: V, error } = useView<Scenes>('scenes', { page });
  return (
    <>
      <Head title="Scenes" sub={<>Episodes that look like the same place, setup and work are one <Term t="scene" />. The buyer counts each scene once, so big scenes are where the hours are wasted. {V ? `${plural(V.total, 'scene')}, largest first.` : ''}</>} />
      <Card><RulePicker compact /></Card>
      {!V ? <Loading error={error} /> : <>
        <Banners scope={V.scope} />
        <Pager total={V.total} page={page} setPage={setPage} />
        <Table rowKey={(s) => s.id} rows={V.rows} href={(s) => u(`scenes/${s.id}`)} empty="No scenes." cols={[
          { h: '#', num: true, f: (s) => s.n },
          { h: '', f: (s) => <span className="strip">{s.strip.map((e) => <Thumb key={e.id} e={e} w={72} />)}</span> },
          { h: 'Scene', f: (s) => <b>{s.name}</b> },
          { h: 'Episodes', num: true, f: (s) => num(s.eps) },
          { h: 'Hours', num: true, f: (s) => fmtH(s.hours) },
          { h: 'Share of hours', num: true, f: (s) => pct(s.share) },
        ]} />
      </>}
    </>
  );
}
