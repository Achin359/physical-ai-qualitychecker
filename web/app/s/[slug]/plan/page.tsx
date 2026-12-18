'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import type { Plan } from '@shared/api';
import { fmtH, mmss, num, pct, plural, sc40 } from '@shared/format';
import { useReport, useU, useView } from '@/components/report';
import { Banners, BarRow, Card, CsvLink, Head, Kpi, Loading, Pager, RulePicker, StatusChip, Table, Term, Thumb } from '@/components/ui';
import { api, track } from '@/lib/client';

function PlanPage() {
  const u = useU(), R = useReport(), router = useRouter(), sp = useSearchParams();
  const [page, setPage] = useState(1), [msg, setMsg] = useState('');
  const { data: P, error } = useView<Plan>('plan', { t: sp.get('t') || undefined, page });
  const head = <Head title="Plan the next submission" sub="Pick a target on the buyer's scale. The plan takes out whole leads that repeat scenes you already have, longest first, or says how many hours of new scenes would do it instead." />;
  if (!P) return <>{head}<Loading error={error} /></>;
  if (!P.cust) return <>{head}<Card><p>The plan uses the buyer-matched rule: all six things counted.</p><RulePicker /></Card></>;
  const p = P.plan;
  const use = async () => {
    if (!p) return; setMsg('');
    try { await api(`/api/subs/${R.slug}/selection?${R.qs()}`, { body: { op: 'plan', t: p.target } }); R.bump(); track('Report action', { Action: 'Plan used as selection', Target: p.target }); router.push(u('select')); }
    catch (e) { setMsg((e as Error).message); }
  };
  return (
    <>
      {head}
      <Banners scope={P.scope} />
      {!p ? <Card>This set already sits at the top of the buyer&apos;s scale.</Card> : <>
        <div className="row"><span className="muted">Target</span>{P.targets.map((x) => <Link key={x} className={`chip ${x === p.target ? 'on' : ''}`} href={`?t=${x}`} onClick={() => setPage(1)}>{x} / 40</Link>)}</div>
        <div className="grid" style={{ marginTop: 10 }}>
          <Kpi title={P.scope.scoped ? 'Your selection now' : P.scope.pool ? 'The pool now' : 'The set now'} big={sc40(p.now)} small="/ 40"><p className="hint">{plural(p.leads_now, 'lead')} · {fmtH(p.total)} · {fmtH(p.repeats_hours)} of <Term t="repeat">repeats</Term>.</p></Kpi>
          {p.by_removal ? <>
            <Kpi title={`Option 1 · take out, to reach ${p.target}`} big={num(p.leads)} small={p.leads === 1 ? 'lead' : 'leads'}><p className="hint">{plural(p.episodes, 'episode')}, {fmtH(p.hours_removed)}. {fmtH(p.hours_left)} stay, estimated {sc40(p.score_after)} / 40.</p><CsvLink kind="plan" extra={{ t: p.target }}>Download the list (CSV)</CsvLink></Kpi>
            <Kpi title={`Option 2 · film new, to reach ${p.target}`} big={fmtH(p.add_hours)} small="of new places or workflows"><p className="hint">Keep everything and record this much in places, layouts or workflows not in the set yet. More footage of scenes already here does not help.</p></Kpi>
          </> : <Kpi title={`Target ${p.target}`} big={sc40(p.ceiling)} small="is the most removal buys"><p className="hint">{p.target} needs new scenes beyond what taking repeats out can reach.</p></Kpi>}
        </div>
        {p.by_removal && R.meta.can.select && <Card><div className="row"><button className="btn primary" onClick={use}>Use option 1 as the selection</button><span className="hint">Keeps {plural(p.leads_now - p.leads, 'lead')} ({fmtH(p.hours_left)}) and opens Select with the full scorecard. Saved for everyone on this submission.</span></div>{msg && <p className="hint err">{msg}</p>}</Card>}
        {p.leads > 0 && <><h2>Where the repeats are</h2><div className="grid">{p.where.map((w) => <Kpi key={w.dim} title={w.title} big={num(w.rows.length)} small="labels">{w.rows.map(([k, h]) => <BarRow key={k} label={k} share={h / Math.max(1e-9, p.hours_removed)} val={fmtH(h)} />)}</Kpi>)}</div>
          <h2>Leads to take out for {p.target} / 40</h2><p className="hint">Each repeats a scene whose longest episode stays. A lead goes whole.</p>
          <Pager total={p.total_leads} page={page} setPage={setPage} />
          <Table rowKey={(rm) => rm.lead} rows={p.page} href={(rm) => u(`episodes/${encodeURIComponent(rm.first.id)}`)} cols={[
            { h: '', f: (rm) => <Thumb e={rm.first} w={84} /> },
            { h: 'Take out', f: (rm) => <><b>{rm.name}</b><div className="sid">{rm.lead}</div>{rm.episodes > 1 && <span className="muted">{plural(rm.episodes, 'episode')}</span>}</> },
            { h: 'Length', num: true, f: (rm) => mmss(rm.hours * 3600) },
            { h: 'Repeat of scene', f: (rm) => rm.scenes.map((s) => <div key={s.id}><Link className="link" href={u(`scenes/${s.id}`)}>Scene {s.n}</Link> <span className="muted">· {s.size} eps</span></div>) },
            { h: 'Keep instead', f: (rm) => (rm.keep ? <Link href={u(`episodes/${encodeURIComponent(rm.keep.id)}`)}><Thumb e={rm.keep} w={84} /></Link> : '–') },
            { h: 'Environment', f: (rm) => rm.env },
            { h: 'Status', f: (rm) => <StatusChip e={rm.first} /> },
          ]} /></>}
      </>}
      <h2>The buyer&apos;s caps</h2>
      <div className="grid">
        <Kpi title="Top 5 environments" big={pct(P.conc.top5)} small={`cap ${P.caps.top5_max}%`} className={P.conc.top5 * 100 > P.caps.top5_max ? 'is-over' : ''} />
        <Kpi title="Top 10 environments" big={pct(P.conc.top10)} small={`cap ${P.caps.top10_max}%`} className={P.conc.top10 * 100 > P.caps.top10_max ? 'is-over' : ''} />
        <Kpi title="Environments present" big={num(P.conc.labels)} small={`at least ${P.caps.min_envs} asked for`} className={P.conc.labels < P.caps.min_envs ? 'is-over' : ''} />
        <Kpi title="Largest environment" big={pct(P.conc.top1)} small={`cap ${P.caps.env_max}%`} className={P.conc.top1 * 100 > P.caps.env_max ? 'is-over' : ''} />
      </div>
      <Table rowKey={(c) => c.dim + c.key} rows={P.over} empty="No category is over a cap." cols={[
        { h: 'Over a cap', f: (c) => <><b>{c.label}</b> <span className="muted">{c.dim}</span></> },
        { h: 'Share now', num: true, f: (c) => pct(c.share) }, { h: 'Cap', num: true, f: (c) => `${c.cap}%` },
        { h: 'Take out to get under', num: true, f: (c) => `${plural(c.pull, 'episode')} · ${fmtH(c.pull_hours)}` },
        { h: 'Of which repeats', num: true, f: (c) => plural(c.rep_n, 'episode') },
      ]} />
      <h2>What to film more of</h2>
      <div className="grid">{P.under.map(({ dim, rows }) => <Kpi key={dim} title={`${dim === 'l1' ? 'Environment' : 'Skill'}: under the buyer's target`} big={num(rows.length)} small="shown">{rows.map((c) => <BarRow key={c.key} label={c.label} share={c.share / ((c.target || 1) / 100)} val={`${pct(c.share)} of ${c.target}%`} />)}</Kpi>)}</div>
    </>
  );
}
export default function Page() { return <Suspense><PlanPage /></Suspense>; }
