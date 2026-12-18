'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Overview } from '@shared/api';
import { fmtH, num, pct, plural, sc10, sc40 } from '@shared/format';
import { MenuChart, PlanChart } from '@/components/charts';
import { useReport, useU, useView } from '@/components/report';
import { Banners, BarRow, Card, CsvLink, Head, Kpi, Loading, RulePicker, Table, Term } from '@/components/ui';
import { UpdateCard } from '@/components/update-card';
import { api, track } from '@/lib/client';

export default function OverviewPage() {
  const u = useU(), R = useReport(), router = useRouter();
  const { data: O, error } = useView<Overview>('overview');
  const [msg, setMsg] = useState('');
  const M = R.meta;
  const head = <Head eyebrow={`Update ${M.version} · built ${String(M.built_at).slice(0, 10)}`} title={M.name}
    sub={`${plural(M.dataset.leads, 'lead')} · ${num(M.dataset.episodes)} episodes · ${fmtH(M.dataset.hours)} · ${num(M.dataset.operators)} operators`} />;
  if (!O) return <>{head}<Loading error={error} /></>;
  const H = O.headline, n = O.next_step;
  const useAsSelection = async (t: number) => {
    setMsg('');
    try { await api(`/api/subs/${R.slug}/selection?${R.qs()}`, { body: { op: 'plan', t } }); R.bump(); track('Report action', { Action: 'Plan used as selection', Target: t }); router.push(u('select')); }
    catch (e) { setMsg((e as Error).message); }
  };

  return (
    <>
      {head}
      <Banners scope={O.scope} />

      {O.cust ? <div className="card hero">
        <div className="grid2">
          <div>
            <span className="eyebrow">Where this set stands with the buyer</span>
            {H.overall100 != null && <div className="big">{sc40(H.overall100)}<small> / 100 overall</small></div>}
            <p style={{ fontSize: 18, margin: '4px 0' }}>Visual diversity <b>{sc40(H.score40)} / {O.scale}</b> <span className="muted">± {H.band} <Term t="band">band</Term></span></p>
            <p>{pct(H.repeat_share)} of the hours are <Term t="repeat">repeats</Term> of a scene already in the {O.scope.pool ? 'pool' : 'set'}: {plural(H.scenes, 'distinct scene')} across {plural(H.leads, 'lead')}.</p>
            <p className="hint">Scored with the <Term t="model">{H.model}</Term> line ({H.deliveries} scored deliveries). Style is part of the 100 and is an estimate until a buyer card sets it{H.overall_ex_style != null ? `; without style the set scores ${sc40(H.overall_ex_style)} / 100` : ''}. <Link className="link" href={u('method')}>How it is scored ›</Link></p>
          </div>
          <div className="next">
            <span className="eyebrow">Next step</span>
            {n ? <>
              <p style={{ fontSize: 17, margin: '6px 0' }}>To reach <b>{n.target} / {O.scale}</b>, take out <b>{plural(n.leads, 'lead')}</b> ({fmtH(n.hours_removed)}) that repeat scenes you already have.</p>
              <p className="hint">{fmtH(n.hours_left)} stay; estimated {sc40(n.score_after)} / {O.scale} after.{n.add_hours != null ? ` Or keep everything and film about ${fmtH(n.add_hours)} in places or workflows not in the set yet.` : ''}</p>
              <div className="row"><Link className="btn primary sm" href={u(`plan?t=${n.target}`)}>See which leads</Link>{M.can.select && <button className="btn sm" onClick={() => useAsSelection(n.target)}>Use it as the selection</button>}</div>
              {msg && <p className="hint err">{msg}</p>}
            </> : <p>Taking repeats out cannot raise this set further. New scenes are the way up: places, layouts or workflows not filmed yet.</p>}
          </div>
        </div>
      </div> : <Card>
        <span className="eyebrow">Visual diversity · custom rule</span>
        <div className="big">{sc10(H.internal10)}<small> / 10</small></div>
        <p>{plural(O.scenes_total, 'distinct scene')} across {plural(H.episodes, 'episode')}. The buyer&apos;s scale and the plan need all six things counted.</p>
      </Card>}

      <UpdateCard slug={R.slug} onPublished={() => { R.reloadMeta(); R.bump(); }} poolScore={O.scope.pool ? H.score40 : null} />

      {O.versions.length > 0 && <><h2>The same set under every model version</h2>
        <p className="hint">Each version is a different fit of the buyer&apos;s past scores. The one in use is marked; an admin can switch on the Method page.</p>
        <Table rowKey={(v) => v.id} rows={O.versions} cols={[
          { h: 'Version', f: (v) => <><b>{v.name}</b>{v.active && <span className="chip ok" style={{ marginLeft: 6 }}>in use</span>}</> },
          { h: 'Visual diversity', num: true, f: (v) => (v.score == null ? <span className="muted">no hard episodes</span> : <b>{sc40(v.score)} / {O.scale}</b>) },
          { h: 'Band', num: true, f: (v) => `± ${v.band}` },
          { h: 'Scores', f: (v) => <span className="muted">{v.basis}</span> },
        ]} /></>}

      {O.cust && O.targets.length > 0 && <><h2>Targets <Link className="link" href={u('plan')} style={{ fontSize: 13 }}>Full plan ›</Link></h2>
        <div className="grid2">
          <Table rowKey={(p) => p.target} rows={O.targets} cols={[
            { h: 'Target', f: (p) => <b>{p.target} / {O.scale}</b> },
            { h: 'Take out', num: true, f: (p) => (p.already ? 'reached' : p.by_removal ? `${plural(p.leads, 'lead')} · ${fmtH(p.hours_removed)}` : <span className="muted">not by removal</span>) },
            { h: 'Hours left', num: true, f: (p) => fmtH(p.hours_left) },
            { h: 'Or film new', num: true, f: (p) => (p.add_hours != null ? fmtH(p.add_hours) : '–') },
            { h: '', f: (p) => <Link className="btn sm" href={u(`plan?t=${p.target}`)}>Plan</Link> },
          ]} />
          <div><PlanChart front={O.frontier} scale={O.scale} dots={O.dots} /><p className="hint">Hours left at each score as repeats come out, longest first. Hover a point.</p></div>
        </div></>}

      <h2>The set</h2>
      <div className="grid">
        <Kpi title="Largest scenes" big={num(O.scenes_total)} small="scenes">{O.largest.map((s) => <BarRow key={s.id} label={s.name} share={s.share} val={`${s.eps} ep`} href={u(`scenes/${s.id}`)} />)}</Kpi>
        <Kpi title="How often each scene was filmed" big={num(O.filmed[0][1])} small="filmed once">{O.filmed.map(([l, x]) => <BarRow key={l} label={l} share={x / Math.max(1, O.scenes_total)} val={num(x)} />)}</Kpi>
        {O.version && <Kpi title={`Version ${O.version.number} · ${O.version.snapshot.slice(0, 10)}`} big={fmtH(O.version.hours_processed)} small="processed this version"><p className="hint">{O.version.note}</p></Kpi>}
        <Kpi title="Environments" big={num(O.l1_count)} small="kinds">{O.l1.map((c) => <BarRow key={c.label} label={c.label} share={c.share} val={pct(c.share)} />)}<Link className="link hint" href={u('categories')}>Against the buyer&apos;s targets ›</Link></Kpi>
        <Kpi title="Quality flags" big={num(O.flagged)} small={`of ${num(H.episodes)} episodes`}>{O.flags.map((f) => <BarRow key={f.flag} warn label={f.flag} share={f.n / Math.max(1, H.episodes)} val={num(f.n)} href={u(`quality?f=${encodeURIComponent(f.flag)}`)} />)}</Kpi>
      </div>

      {O.batches && <><h2>Diverse batches</h2><p className="hint">For each internal target out of 10, the most hours that reach it. Every scene keeps its longest episode; batches are nested. Internal score now {sc10(H.internal10)} / 10, about {num(Math.round(H.eff))} evenly filmed scenes.</p>
        <div className="grid2">
          <Table rowKey={(r) => String(r.target)} rows={O.batches} cols={[
            { h: 'Batch', f: (r) => (r.target === 'all' ? <b>Everything</b> : <b>{r.target} / 10</b>) },
            { h: 'Score', num: true, f: (r) => sc10(r.score) },
            { h: 'Episodes', num: true, f: (r) => num(r.episodes) },
            { h: 'Hours', num: true, f: (r) => fmtH(r.hours) },
            { h: 'Share', num: true, f: (r) => pct(r.share) },
            { h: 'May repeat another scene', num: true, f: (r) => num(r.may_repeat) },
            { h: '', f: (r) => <CsvLink kind="batch" extra={{ t: String(r.target) }}>CSV</CsvLink> },
          ]} />
          <MenuChart curve={O.curve} total={H.hours} />
        </div></>}

      <RulePicker compact />
      <p className="hint" style={{ marginTop: 16 }}>{num(O.repeats)} repeats under this rule · <Link className="link" href={u('method')}>How we scored it ›</Link></p>
    </>
  );
}
