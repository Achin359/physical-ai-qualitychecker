'use client';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { useReport, useU } from '@/components/report-context';
import { Card, Head, PL, RulePicker, StatusChip, Thumb, epName } from '@/components/ui';
import { api } from '@/lib/client';
import { closeNote, inBatch, menuRows, mmss, pct, pRepeat } from '@/lib/scoring/core';
import { PARAMS } from '@/lib/scoring/types';

export default function EpisodePage({ params }: { params: Promise<{ id: string }> }) {
  const u = useU();
  const { id: raw } = use(params), id = decodeURIComponent(raw);
  const { byId, slug, scenes, g, stats, mask, rule, ledger } = useReport();
  const e = byId.get(id);
  const [d, setD] = useState<any>(null);
  useEffect(() => { api(`/api/subs/${slug}/episodes/${encodeURIComponent(id)}`).then(setD).catch(() => setD({ error: true })); }, [slug, id]);
  if (!e) return <Card>Not found. <Link className="link" href={u('episodes')}>All episodes</Link></Card>;
  const s = scenes.byId.get(g.scene(e)), pr = g.pr(e) ? byId.get(g.pr(e)!) : null, prs = pr ? scenes.byId.get(g.scene(pr)) : null;
  const ticked = PARAMS.map((_, i) => i).filter((i) => mask & (1 << i));
  const c = ledger.carried[e.lead];
  const kv: [string, React.ReactNode][] = [
    ['Lead', <><span className="sid">{e.lead}</span> <StatusChip lead={e.lead} /></>], ['Episode uuid', <span className="sid">{e.uuid}</span>],
    ...(c ? [['Evaluated before', `${c.from} (${c.via === 'file' ? 'same file' : 'your mapping'})`] as [string, string]] : []),
    ['Task', d?.descr || ''], ['Environment', `${e.l1} › ${e.l2} › ${e.l3}`], ['Skill group', e.skill], ['Job family', e.job],
    ['Difficulty (your label)', e.diff], ['Difficulty (from the footage)', <><b>{e.fdiff}</b> <span className="muted">{e.fmoment || ''}</span></>],
    ['Task id', e.task], ['Operator', <span className="sid">{e.op}</span>], ['Business', d?.biz || ''], ['Length', mmss(e.dur)], ['Source', <span className="sid">{d?.source || ''}</span>],
  ];
  return (
    <>
      <Head back={[u('episodes'), 'All episodes']} eyebrow={<span className="sid">{e.id}</span>} title={epName(e)} sub={`${e.card.workspace} · ${mmss(e.dur)} · operator ${e.op}`} />
      <div className="grid2">
        <Card><Thumb e={e} w={520} /><p className="hint">Video playback reads from your storage bucket. The mock pipeline has no video files, so a colour tile stands in for stills.</p></Card>
        <Card><span className="eyebrow">The six things</span>
          <div className="kv" style={{ marginTop: 8 }}>{d && !d.error ? PARAMS.map((p) => <><span key={p} className="k">{PL[p]}</span><span key={p + 'v'}>{Array.isArray(d.card?.[p]) ? d.card[p].join(', ') : d.card?.[p] || ''}</span></>) : <span className="muted">Loading…</span>}</div>
          <p style={{ marginTop: 12 }}><span className="eyebrow">Scene </span>{s ? <Link className="link" href={u(`scenes/${s.id}`)}>Scene {s.n}: {s.name} · {s.eps.length} episodes ›</Link> : <span className="muted">Not in the pool (submitted).</span>}</p>
          {pr && prs && <p><span className="eyebrow">Probable repeat in another scene </span><Link className="link" href={u(`episodes/${encodeURIComponent(pr.id)}`)}>{epName(pr)} (scene {prs.n}) ›</Link></p>}
          <p><span className="eyebrow">Batches that keep it </span>{menuRows(stats).map((r) => <span key={r.target} className={`chip ${inBatch(e, r, g) ? 'ok' : 'off'}`}>{inBatch(e, r, g) ? '✓' : '✕'} {r.target} / 10</span>)}</p>
          <RulePicker />
        </Card>
      </div>
      <h2>Look-alikes</h2>
      <p className="hint">The most similar episodes in the same location. The headline says whether the grouping put each in the same scene; the percentage is how likely the pair is a repeat under the current rule; chips show which things look the same.</p>
      {!d ? <p className="hint">Loading look-alikes…</p> : d.error ? <p className="hint err">Could not load the look-alikes.</p> : !d.la.length ? <p className="hint">No close look-alikes.</p> :
        <div className="lagrid">{d.la.filter((x: any) => byId.has(x.id)).map((x: any) => {
          const o = byId.get(x.id)!, grouped = g.scene(o) === g.scene(e), diff = ticked.filter((i) => x.same[i] < 0.5).length;
          const p = mask === 63 ? x.prk[rule - 1] : pRepeat(ticked.map((i) => 1 - x.same[i]), rule);
          return <Link key={x.id} href={u(`episodes/${encodeURIComponent(o.id)}`)} className="card" style={{ margin: 0 }}>
            <Thumb e={o} w={220} /><div><b>{epName(o)}</b></div><div className="muted">{o.card.workspace} · {mmss(o.dur)}</div>
            <div className={grouped ? 'good' : ''}>{grouped ? 'Same scene (grouped)' : 'Different scene (grouped)'}</div>
            <div className="muted">{pct(p)} likely a repeat · {diff} of {ticked.length} differ</div>
            {closeNote(grouped, p) && <div className="hint under">{closeNote(grouped, p)}</div>}
            <div>{PARAMS.map((pp, i) => <span key={pp} className={`chip ${!(mask & (1 << i)) ? 'off' : x.same[i] >= 0.5 ? 'same' : 'diff'}`} title={`${Math.round(100 * x.same[i])}% sure it is the same`}>{PL[pp]}</span>)}</div>
          </Link>; })}</div>}
      <div className="grid2">
        <div><h2>Details</h2><Card><div className="kv">{kv.map(([k, v]) => <><span key={k} className="k">{k}</span><span key={k + 'v'}>{v}</span></>)}</div></Card></div>
        <div><h2>Quality</h2><Card>{e.q.flags.length ? e.q.flags.map((f) => <span key={f} className="chip warn">{f}</span>) : <p>No quality flags.</p>}
          <div className="kv" style={{ marginTop: 8 }}><span className="k">Blurry stills</span><span>{pct(e.q.blur)}</span><span className="k">Too dark</span><span>{pct(e.q.dark)}</span><span className="k">Too bright</span><span>{pct(e.q.bright)}</span><span className="k">Frames missing</span><span>{(100 * e.q.dropped).toFixed(1)}%</span></div></Card></div>
      </div>
    </>
  );
}
