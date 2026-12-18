'use client';
import Link from 'next/link';
import { Fragment, use } from 'react';
import type { EpisodeDetail } from '@shared/api';
import { mmss, PARAM_LABEL, PARAMS, pct } from '@shared/format';
import { useU, useView } from '@/components/report';
import { Card, Head, Loading, RulePicker, StatusChip, Thumb } from '@/components/ui';

export default function EpisodePage({ params }: { params: Promise<{ id: string }> }) {
  const u = useU();
  const { id: raw } = use(params), id = decodeURIComponent(raw);
  const { data: d, error } = useView<EpisodeDetail>(`episodes/${encodeURIComponent(id)}`);
  if (!d) return error ? <Card>{error} <Link className="link" href={u('episodes')}>All episodes</Link></Card> : <Loading />;
  const e = d.ep;
  const kv: [string, React.ReactNode][] = [
    ['Lead', <><span className="sid">{e.lead}</span> <StatusChip e={e} /></>], ['Episode uuid', <span className="sid">{e.uuid}</span>],
    ...(d.carried ? [['Evaluated before', `${d.carried.from} (${d.carried.via === 'file' ? 'same file' : 'your mapping'})`] as [string, string]] : []),
    ['Task', d.descr], ['Environment', `${e.l1} › ${e.l2} › ${e.l3}`], ['Skill group', e.skill], ['Job family', e.job],
    ['Difficulty (your label)', e.diff], ['Difficulty (from the footage)', <><b>{e.fdiff}</b> <span className="muted">{d.fmoment || ''}</span></>],
    ['Task id', d.task], ['Operator', <span className="sid">{e.op}</span>], ['Business', d.biz], ['Length', mmss(e.dur)], ['Source', <span className="sid">{d.source}</span>],
  ];
  return (
    <>
      <Head back={[u('episodes'), 'All episodes']} eyebrow={<span className="sid">{e.id}</span>} title={e.name} sub={`${e.ws} · ${mmss(e.dur)} · operator ${e.op}`} />
      <div className="grid2">
        <Card><Thumb e={e} w={520} /><p className="hint">Video playback reads from your storage bucket. Without one, a colour tile stands in for stills.</p></Card>
        <Card><span className="eyebrow">The six things</span>
          <div className="kv" style={{ marginTop: 8 }}>{PARAMS.map((p) => <Fragment key={p}><span className="k">{PARAM_LABEL[p]}</span><span>{d.things[p]}</span></Fragment>)}</div>
          <p style={{ marginTop: 12 }}><span className="eyebrow">Scene </span>{d.scene ? <Link className="link" href={u(`scenes/${d.scene.id}`)}>Scene {d.scene.n}: {d.scene.name} · {d.scene.eps} episodes ›</Link> : <span className="muted">Not in the pool (submitted).</span>}</p>
          {d.repeat_of && <p><span className="eyebrow">Probable repeat in another scene </span><Link className="link" href={u(`episodes/${encodeURIComponent(d.repeat_of.ep.id)}`)}>{d.repeat_of.ep.name} (scene {d.repeat_of.scene_n}) ›</Link></p>}
          <p><span className="eyebrow">Batches that keep it </span>{d.batches.map((r) => <span key={r.target} className={`chip ${r.kept ? 'ok' : 'off'}`}>{r.kept ? '✓' : '✕'} {r.target} / 10</span>)}</p>
          <RulePicker compact />
        </Card>
      </div>
      <h2>Look-alikes</h2>
      <p className="hint">The most similar episodes in the same location. Each card says whether the grouping put it in the same scene, how likely the pair is a repeat under the current rule, and which things look the same (green) or different (red).</p>
      {!d.lookalikes.length ? <p className="hint">No close look-alikes.</p> :
        <div className="lagrid">{d.lookalikes.map((x) => (
          <Link key={x.ep.id} href={u(`episodes/${encodeURIComponent(x.ep.id)}`)} className="card" style={{ margin: 0 }}>
            <Thumb e={x.ep} w={220} /><div><b>{x.ep.name}</b></div><div className="muted">{x.ep.ws} · {mmss(x.ep.dur)}</div>
            <div className={x.grouped ? 'good' : ''}>{x.grouped ? 'Same scene (grouped)' : 'Different scene (grouped)'}</div>
            <div className="muted">{pct(x.p)} likely a repeat · {x.differ} of {d.ticked} differ</div>
            {x.note && <div className="hint under">{x.note}</div>}
            <div>{x.chips.map((c) => <span key={c.label} className={`chip ${c.state}`} title={`${c.sure}% sure it is the same`}>{c.label}</span>)}</div>
          </Link>))}</div>}
      <div className="grid2">
        <div><h2>Details</h2><Card><div className="kv">{kv.map(([k, v]) => <Fragment key={k}><span className="k">{k}</span><span>{v}</span></Fragment>)}</div></Card></div>
        <div><h2>Quality</h2><Card>{e.flags.length ? e.flags.map((f) => <span key={f} className="chip warn">{f}</span>) : <p>No quality flags.</p>}
          <div className="kv" style={{ marginTop: 8 }}><span className="k">Blurry stills</span><span>{pct(d.quality.blur)}</span><span className="k">Too dark</span><span>{pct(d.quality.dark)}</span><span className="k">Too bright</span><span>{pct(d.quality.bright)}</span><span className="k">Frames missing</span><span>{(100 * d.quality.dropped).toFixed(1)}%</span></div></Card></div>
      </div>
    </>
  );
}
