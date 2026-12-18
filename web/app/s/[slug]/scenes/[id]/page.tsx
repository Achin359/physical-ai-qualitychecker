'use client';
import Link from 'next/link';
import { use, useState } from 'react';
import type { SceneDetail } from '@shared/api';
import { fmtH, mmss, num, PARAM_LABEL, PARAMS, pct, plural } from '@shared/format';
import { useU, useView } from '@/components/report';
import { Banners, Card, Head, Loading, Pager, RulePicker, Table, Thumb } from '@/components/ui';

export default function ScenePage({ params }: { params: Promise<{ id: string }> }) {
  const u = useU();
  const { id } = use(params);
  const [page, setPage] = useState(1);
  const { data: V, error } = useView<SceneDetail>(`scenes/${id}`, { page });
  if (!V) return error ? <Card>{error} <Link className="link" href={u('scenes')}>All scenes</Link></Card> : <Loading />;
  const s = V.scene;
  return (
    <>
      <Head back={[u('scenes'), 'All scenes']} eyebrow={`Scene ${s.n} of ${num(V.total_scenes)} · different scenes when at least ${V.rule} of the six differ`} title={s.name} sub={`${plural(s.eps, 'episode')} · ${plural(s.leads, 'lead')} · ${fmtH(s.hours)}`} />
      <Banners scope={V.scope} />
      <Card><span className="eyebrow">What this scene looks like</span><div className="kv" style={{ marginTop: 8 }}>
        <span className="k">Work</span><span>{s.work.map(([v, n]) => `${v}${s.eps > 1 ? ` (${n} of ${s.eps})` : ''}`).join(', ')}</span>
        <span className="k">Workspace</span><span>{s.workspace.map(([v, n]) => `${v}${s.eps > 1 ? ` (${n})` : ''}`).join('; ')}</span>
        <span className="k">Place</span><span>{s.place}</span>
      </div></Card>
      <h2>Closest other scenes</h2>
      {!V.cust || !V.near ? <p className="hint">Shown for the all-six rule only.</p> : !V.near.length ? <p className="hint">No other scene is close to this one.</p> :
        <div className="lagrid">{V.near.map((n) => (
          <Link key={n.scene} href={u(`scenes/${n.scene}`)} className="card" style={{ margin: 0 }}>
            <span className="strip">{n.a && <Thumb e={n.a} w={110} />}{n.b && <Thumb e={n.b} w={110} />}</span>
            <div><b>{n.name}</b></div><div className="muted">Scene {n.n} · {plural(n.eps, 'episode')} · {fmtH(n.hours)}</div>
            <div>{n.p == null ? 'Under 5% likely a repeat' : `${pct(n.p)} likely a repeat`} · {n.differ} of 6 differ</div>
            {n.note && <div className="hint under">{n.note}</div>}
            <div>{PARAMS.map((p, i) => <span key={p} className={`chip ${n.same[i] >= 0.5 ? 'same' : 'diff'}`} title={`${Math.round(100 * n.same[i])}% sure it is the same`}>{PARAM_LABEL[p]}</span>)}</div>
          </Link>))}</div>}
      <h2>Episodes in this scene</h2>
      <Pager total={V.page_total} page={page} setPage={setPage} />
      <Table rowKey={(e) => e.id} rows={V.rows} href={(e) => u(`episodes/${encodeURIComponent(e.id)}`)} cols={[
        { h: '', f: (e) => <Thumb e={e} w={84} /> },
        { h: 'Episode', f: (e) => <><b>{e.name}</b><div className="sid">{e.lead}</div></> },
        { h: 'Workspace', f: (e) => e.ws },
        { h: 'Length', num: true, f: (e) => mmss(e.dur) },
        { h: 'Operator', f: (e) => <span className="sid">{e.op}</span> },
        { h: 'In batches up to', num: true, f: (e) => (e.batches_up_to != null ? `${e.batches_up_to} / 10` : <span className="muted">everything only</span>) },
      ]} />
      <p className="hint">The longest episode of each scene stays in every batch.</p>
      <Card><RulePicker compact /></Card>
    </>
  );
}
