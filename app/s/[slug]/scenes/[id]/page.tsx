'use client';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { useReport, useU } from '@/components/report-context';
import { Card, Head, PL, Pager, PAGE_N, RulePicker, Table, Thumb, epName } from '@/components/ui';
import { api } from '@/lib/client';
import { closeNote, fmtH, keptTargets, mmss, num, pct, plural } from '@/lib/scoring/core';
import { PARAMS } from '@/lib/scoring/types';

export default function ScenePage({ params }: { params: Promise<{ id: string }> }) {
  const u = useU();
  const { id } = use(params);
  const { scenes, slug, g, stats, byId, custOK, rule } = useReport();
  const s = scenes.byId.get(Number(id));
  const [near, setNear] = useState<any[] | null>(null), [page, setPage] = useState(1);
  useEffect(() => { if (!custOK) return; setNear(null); api(`/api/subs/${slug}/scenes/${id}?k=${rule}`).then((d) => setNear(d.near)).catch(() => setNear([])); }, [slug, id, rule, custOK]);
  if (!s) return <Card>Not found under this rule. <Link className="link" href={u('scenes')}>All scenes</Link></Card>;
  const top = (field: 'work_kind' | 'workspace') => { const c = new Map<string, number>(); s.eps.forEach((e) => { const v = e.card[field]; if (v) c.set(v, (c.get(v) || 0) + 1); }); return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5); };
  return (
    <>
      <Head back={[u('scenes'), 'All scenes']} eyebrow={`Scene ${s.n} of ${num(scenes.list.length)} · different scenes when at least ${rule} differ`} title={s.name} sub={`${plural(s.eps.length, 'episode')} · ${plural(new Set(s.eps.map((e) => e.lead)).size, 'lead')} · ${fmtH(s.hours)}`} />
      <Card><span className="eyebrow">What this scene looks like</span><div className="kv" style={{ marginTop: 8 }}>
        <span className="k">Work</span><span>{top('work_kind').map(([v, n]) => `${v}${s.eps.length > 1 ? ` (${n} of ${s.eps.length})` : ''}`).join(', ')}</span>
        <span className="k">Workspace</span><span>{top('workspace').map(([v, n]) => `${v}${s.eps.length > 1 ? ` (${n})` : ''}`).join('; ')}</span>
        <span className="k">Place</span><span>{s.lead.l1} › {s.lead.l2} › {s.lead.l3}</span>
      </div></Card>
      <h2>Closest other scenes</h2>
      {!custOK ? <p className="hint">Shown for the all-six rule only.</p> : near == null ? <p className="hint">Loading…</p> : !near.length ? <p className="hint">No other scene is close to this one.</p> :
        <div className="lagrid">{near.map((n) => { const o = scenes.byId.get(n.scene); if (!o) return null; const a = byId.get(n.here), b = byId.get(n.there); return (
          <Link key={n.scene} href={u(`scenes/${n.scene}`)} className="card" style={{ margin: 0 }}>
            <span className="strip">{a && <Thumb e={a} w={110} />}{b && <Thumb e={b} w={110} />}</span>
            <div><b>{o.name}</b></div><div className="muted">Scene {o.n} · {plural(o.eps.length, 'episode')} · {fmtH(o.hours)}</div>
            <div>{n.p == null ? 'Under 5% likely a repeat' : `${pct(n.p)} likely a repeat`} · {n.same.filter((x: number) => x < 0.5).length} of 6 differ</div>
            {closeNote(false, n.p) && <div className="hint under">{closeNote(false, n.p)}</div>}
            <div>{PARAMS.map((p, i) => <span key={p} className={`chip ${n.same[i] >= 0.5 ? 'same' : 'diff'}`} title={`${Math.round(100 * n.same[i])}% sure it is the same`}>{PL[p]}</span>)}</div>
          </Link>); })}</div>}
      <h2>Episodes in this scene</h2>
      <Pager total={s.eps.length} page={page} setPage={setPage} />
      <Table rowKey={(e) => e.id} rows={s.eps.slice((page - 1) * PAGE_N, page * PAGE_N)} href={(e) => u(`episodes/${encodeURIComponent(e.id)}`)} cols={[
        { h: '', f: (e) => <Thumb e={e} w={84} /> },
        { h: 'Episode', f: (e) => <><b>{epName(e)}</b><div className="sid">{e.lead}</div></> },
        { h: 'Workspace', f: (e) => e.card.workspace },
        { h: 'Length', num: true, f: (e) => mmss(e.dur) },
        { h: 'Operator', f: (e) => <span className="sid">{e.op}</span> },
        { h: 'In batches up to', num: true, f: (e) => { const t = keptTargets(e, stats, g); return t.length ? `${Math.max(...t)} / 10` : <span className="muted">everything only</span>; } },
      ]} />
      <p className="hint">The longest episode of each scene stays in every batch.</p>
      <Card><RulePicker /></Card>
    </>
  );
}
