'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { useReport, useU } from '@/components/report-context';
import { Banners, BarRow, Card, Head, Kpi, Pager, PAGE_N, RulePicker, StatusChip, Table, Thumb, epName } from '@/components/ui';
import { downloadCSV, track } from '@/lib/client';
import { buyerScore, catStats, concentration, fmtH, keptShare, mmss, num, pct, plan, plural, removalSeq, repeatsOf, sc40, targetList } from '@/lib/scoring/core';
import type { Dim } from '@/lib/scoring/types';

function PlanPage() {
  const u = useU();
  const R = useReport(), router = useRouter(), sp = useSearchParams();
  const { cfg, eps, g, custOK, scenes } = R;
  const [page, setPage] = useState(1);
  const ks = useMemo(() => keptShare(eps, g), [eps, g]);
  const now = buyerScore(cfg, ks.share), ts = targetList(cfg, now);
  const t = ts.includes(Number(sp.get('t'))) ? Number(sp.get('t')) : ts[0];
  const seq = useMemo(() => removalSeq(eps, g), [eps, g]);
  const p = useMemo(() => (t ? plan(cfg, eps, g, t, seq) : null), [cfg, eps, g, t, seq]);
  const reps = useMemo(() => new Set(repeatsOf(eps, g).map((r) => r.e.id)), [eps, g]);
  if (!custOK) return <><Head title="Plan for the next submission" /><Card><p>The plan uses the buyer-matched rule: all six things ticked.</p><RulePicker /></Card></>;
  if (!p) return <><Head title="Plan for the next submission" /><Card>This set already sits at the top of the buyer&apos;s scale ({sc40(now)} / {cfg.scale}).</Card></>;
  const nLeads = new Set(eps.map((e) => e.lead)).size;
  const by = (dim: Dim) => { const m = new Map<string, number>(); p.leads.forEach((rm) => rm.eps.forEach((x) => { const v = (x.e as any)[dim] || 'No label'; m.set(v, (m.get(v) || 0) + x.e.dur / 3600); })); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
  const over = (['l1', 'l2', 'l3', 'skill'] as Dim[]).flatMap((d) => catStats(cfg, eps, d, reps).filter((c) => c.over).map((c) => ({ ...c, dim: d }))).sort((a, b) => b.pull_hours - a.pull_hours);
  const conc = concentration(catStats(cfg, eps, 'l1', reps));
  const under = (['l1', 'skill'] as Dim[]).map((d) => ({ d, rows: catStats(cfg, eps, d, reps).filter((c) => c.under).sort((a, b) => b.target! - 100 * b.share - (a.target! - 100 * a.share)).slice(0, 8) }));
  const csv = () => {
    const lines: unknown[][] = [['action', 'lead_id', 'episode_uuid', 'episode_id', 'hours', 'scene', 'keep_instead', 'lead_status', 'environment_l1', 'environment_l2', 'environment_l3', 'skill_group', 'job_family', 'difficulty', 'operator_id']];
    eps.slice().sort((a, b) => Number(p.removeIds.has(b.id)) - Number(p.removeIds.has(a.id)) || (a.lead < b.lead ? -1 : 1)).forEach((e) => { const keep = p.leads.flatMap((r) => r.eps).find((x) => x.e.id === e.id)?.keep; lines.push([p.removeIds.has(e.id) ? 'remove' : 'keep', e.lead, e.uuid, e.id, (e.dur / 3600).toFixed(4), scenes.byId.get(g.scene(e))?.n, keep?.id || '', R.leadStatus(e.lead), e.l1, e.l2, e.l3, e.skill, e.job, e.diff, e.op]); });
    downloadCSV(`${R.slug}_v${R.report.version}_plan-${t}-of-40.csv`, lines); track('Report action', { Action: 'Downloaded plan CSV', Target: t });
  };
  const use = () => { const keep = new Set(eps.filter((e) => !p.removeIds.has(e.id)).map((e) => e.id)); R.setSel(keep, `plan ${t}`); track('Report action', { Action: 'Plan used as selection', Target: t }); router.push(u('select')); };
  return (
    <>
      <Head title="Plan for the next submission" sub={`Pick a target on the buyer's scale. The plan drops whole leads, the longest repeats first, or says how many hours of new scenes would do instead. Rule: at least ${R.rule} of 6 differ.`} />
      <Banners />
      <div className="row">{ts.map((x) => <Link key={x} className={`chip ${x === t ? 'on' : ''}`} href={`?t=${x}`}>{x} / 40</Link>)}</div>
      <div className="grid" style={{ marginTop: 10 }}>
        <Kpi title={R.scope ? 'Scored on your selection' : R.pool ? 'The pool' : 'As submitted'} big={sc40(p.now)} small="/ 40"><p className="hint">{plural(nLeads, 'lead')} · {plural(eps.length, 'episode')} · {fmtH(p.total)} · {fmtH(p.total - p.kept)} of repeats.</p></Kpi>
        {p.by_removal ? <>
          <Kpi title={`Remove, to reach ${t}`} big={num(p.leads.length)} small={p.leads.length === 1 ? 'lead' : 'leads'}><p className="hint">{plural(p.removeIds.size, 'episode')}, {fmtH(p.hours_removed)}: whole leads, longest repeats first. {fmtH(p.hours_left)} left, estimated {sc40(p.score_after)} / 40.</p><button className="btn sm" onClick={csv}>Download the list (CSV)</button></Kpi>
          <Kpi title={`Or add, to reach ${t}`} big={fmtH(p.add_hours)} small="of new workplaces or workflows"><p className="hint">Keep everything and record this many hours in places or workflows not in the set yet. More footage of scenes already here does not count.</p></Kpi>
        </> : <Kpi title={`Target ${t}`} big={sc40(cfg.ceiling)} small="is the most removal buys"><p className="hint">{t} needs new scenes beyond what the line can price.</p></Kpi>}
      </div>
      {p.by_removal && <Card><div className="row"><button className="btn primary" onClick={use}>Use this plan as the selection</button><span className="hint">Keeps {plural(nLeads - p.leads.length, 'lead')} ({fmtH(p.hours_left)}) and opens Select with the full scorecard. Saved for everyone on this submission.</span></div></Card>}
      {p.leads.length > 0 && <><h2>Where the repeats are</h2><div className="grid">{(['l1', 'l2', 'skill'] as Dim[]).map((d) => <Kpi key={d} title={{ l1: 'Environment', l2: 'Location', skill: 'Skill group' }[d as 'l1']!} big={num(by(d).length)} small="labels">{by(d).slice(0, 7).map(([k, h]) => <BarRow key={k} label={k} share={h / p.hours_removed} val={fmtH(h)} />)}</Kpi>)}</div>
        <h2>Leads to remove for {t} / 40</h2><p className="hint">Each lead repeats a scene whose longest episode stays. A lead goes whole.</p>
        <Pager total={p.leads.length} page={page} setPage={setPage} />
        <Table rowKey={(rm) => rm.lead} rows={p.leads.slice((page - 1) * PAGE_N, page * PAGE_N)} href={(rm) => u(`episodes/${encodeURIComponent(rm.eps[0].e.id)}`)} cols={[
          { h: '', f: (rm) => <span className="strip">{rm.eps.slice(0, 2).map((x) => <Thumb key={x.e.id} e={x.e} w={84} />)}</span> },
          { h: 'Remove', f: (rm) => <><b>{epName(rm.eps[0].e)}</b><div className="sid">{rm.lead}</div>{rm.eps.length > 1 && <span className="muted">{plural(rm.eps.length, 'episode')}</span>}</> },
          { h: 'Length', num: true, f: (rm) => mmss(rm.hours * 3600) },
          { h: 'Repeat of scene', f: (rm) => [...new Set(rm.eps.map((x) => x.scene))].map((s) => { const sc = scenes.byId.get(s); return sc ? <div key={s}><Link className="link" href={u(`scenes/${s}`)}>Scene {sc.n}</Link> <span className="muted">· {sc.eps.length} eps</span></div> : null; }) },
          { h: 'Keep instead', f: (rm) => (rm.eps[0].keep ? <Link href={u(`episodes/${encodeURIComponent(rm.eps[0].keep.id)}`)}><Thumb e={rm.eps[0].keep} w={84} /></Link> : '–') },
          { h: 'Environment', f: (rm) => `${rm.eps[0].e.l1} › ${rm.eps[0].e.l2}` },
          { h: 'Status', f: (rm) => <StatusChip lead={rm.lead} /> },
        ]} /></>}
      <h2>The buyer&apos;s caps</h2>
      <div className="grid">
        <Kpi title="Top 5 environments" big={pct(conc.top5)} small={`cap ${cfg.caps.top5_max}%`} className={conc.top5 * 100 > cfg.caps.top5_max ? 'is-over' : ''} />
        <Kpi title="Top 10 environments" big={pct(conc.top10)} small={`cap ${cfg.caps.top10_max}%`} className={conc.top10 * 100 > cfg.caps.top10_max ? 'is-over' : ''} />
        <Kpi title="Environments present" big={num(conc.labels)} small={`at least ${cfg.caps.min_envs} asked for`} className={conc.labels < cfg.caps.min_envs ? 'is-over' : ''} />
        <Kpi title="Largest environment" big={pct(conc.top1)} small={`cap ${cfg.caps.env_max}%`} className={conc.top1 * 100 > cfg.caps.env_max ? 'is-over' : ''} />
      </div>
      {over.length ? <Table rowKey={(c) => c.dim + c.key} rows={over} cols={[
        { h: 'Over a cap', f: (c) => <><b>{c.label}</b> <span className="muted">{c.dim}</span></> },
        { h: 'Share now', num: true, f: (c) => pct(c.share) }, { h: 'Cap', num: true, f: (c) => `${c.cap}%` },
        { h: 'Pull to get under', num: true, f: (c) => `${plural(c.pull, 'episode')} · ${fmtH(c.pull_hours)}` },
        { h: 'Of which repeats', num: true, f: (c) => plural(c.rep_n, 'episode') },
      ]} /> : <p className="hint">No category is over a cap.</p>}
      <h2>What to add</h2>
      <div className="grid">{under.map(({ d, rows }) => <Kpi key={d} title={`${d === 'l1' ? 'Environment' : 'Skill'}: under target`} big={num(rows.length)} small="shown">{rows.map((c) => <BarRow key={c.key} label={c.label} share={c.share / ((c.target || 1) / 100)} val={`${pct(c.share)} of ${c.target}%`} />)}</Kpi>)}</div>
    </>
  );
}
export default function Page() { return <Suspense><PlanPage /></Suspense>; }
