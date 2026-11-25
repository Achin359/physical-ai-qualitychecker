'use client';
import { useState } from 'react';
import { useReport, useU } from '@/components/report-context';
import { Card, Head, Pager, PAGE_N, RulePicker, Table, Thumb } from '@/components/ui';
import { fmtH, num, pct, plural } from '@/lib/scoring/core';

export default function Scenes() {
  const u = useU();
  const { scenes, hours } = useReport();
  const [page, setPage] = useState(1);
  const S = scenes.list;
  return (
    <>
      <Head title="Scenes" sub={`${plural(S.length, 'scene')} under the current rule, largest first.`} />
      <Card><RulePicker /></Card>
      <Pager total={S.length} page={page} setPage={setPage} />
      <Table rowKey={(s) => s.id} rows={S.slice((page - 1) * PAGE_N, page * PAGE_N)} href={(s) => u(`scenes/${s.id}`)} cols={[
        { h: '#', num: true, f: (s) => s.n },
        { h: '', f: (s) => <span className="strip">{s.eps.slice(0, 4).map((e) => <Thumb key={e.id} e={e} w={72} />)}</span> },
        { h: 'Scene', f: (s) => <b>{s.name}</b> },
        { h: 'Episodes', num: true, f: (s) => num(s.eps.length) },
        { h: 'Hours', num: true, f: (s) => fmtH(s.hours) },
        { h: 'Share of hours', num: true, f: (s) => pct(s.hours / hours) },
      ]} />
    </>
  );
}
