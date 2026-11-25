'use client';
import Link from 'next/link';
import { useMemo } from 'react';
import { MenuChart, PlanChart } from '@/components/charts';
import { useReport, useU } from '@/components/report-context';
import { Banners, BarRow, Card, Head, Kpi, RulePicker, Table } from '@/components/ui';
import { UpdateCard } from '@/components/update-card';
import { downloadCSV, track } from '@/lib/client';
import { buyerScore, catStats, everythingRow, fmtH, inBatch, keptShare, menuRows, num, pct, plan, planFrontier, plural, removalSeq, repeatsOf, sc10, sc40, targetList } from '@/lib/scoring/overview';

export default function Overview() {
  const u = useU();
  const R = useReport();
  const { report, cfg, eps, g, stats, scenes, custOK, hours, pool, scope } = R;
  const ks = useMemo(() => keptShare(eps, g), [eps, g]);
  const now = buyerScore(cfg, ks.share);
  const seq = useMemo(() => (custOK ? removalSeq(eps, g) : null), [eps, g, custOK]);
  const targets = custOK ? targetList(cfg, now) : [];
  const plans = useMemo(() => (seq ? targets.map((t) => plan(cfg, eps, g, t, seq)) : []), [seq, targets.join(','), cfg, eps, g]);
  const l1 = useMemo(() => catStats(cfg, eps, 'l1', new Set()).filter((c) => c.n), [cfg, eps]);
  const nLeads = new Set(eps.map((e) => e.lead)).size, S = scenes.list;
  const flagged = eps.filter((e) => e.q.flags.length).length;
  const buckets: [string, number][] = [['Filmed once', S.filter((s) => s.eps.length === 1).length], ['2 to 3 times', S.filter((s) => s.eps.length >= 2 && s.eps.length <= 3).length], ['4 to 9 times', S.filter((s) => s.eps.length >= 4 && s.eps.length <= 9).length], ['10 or more times', S.filter((s) => s.eps.length >= 10).length]];
  const V = report.versions.at(-1);
  const rows = [everythingRow(stats, eps.length, hours), ...menuRows(stats)];

  const batchCSV = (t: number | 'all') => {
    const row = rows.find((r) => r.target === t)!;
    const lines: unknown[][] = [['lead_id', 'episode_uuid', 'episode_id', 'lead_status', 'hours', 'scene', 'scene_name', 'task_id', 'environment_l1', 'environment_l2', 'environment_l3', 'skill_group', 'job_family', 'difficulty', 'difficulty_buyer_grading', 'operator_id', 'quality_flags', 'probable_repeat_of']];
    eps.filter((e) => t === 'all' || inBatch(e, row as any, g)).forEach((e) => { const s = scenes.byId.get(g.scene(e))!; lines.push([e.lead, e.uuid, e.id, R.leadStatus(e.lead), (e.dur / 3600).toFixed(4), s.n, s.name, e.task, e.l1, e.l2, e.l3, e.skill, e.job, e.diff, e.fdiff || '', e.op, e.q.flags.join('; '), g.pr(e) || '']); });
    downloadCSV(`${report.slug}_k${g.k}_${t === 'all' ? 'all-episodes' : `score-${t}`}.csv`, lines);
    track('Report action', { Action: 'Downloaded batch CSV', Target: t });
  };

  return (
    <>
      <Head eyebrow={`Update ${report.version} · built ${String(report.built_at).slice(0, 10)}`} title={report.name}
        sub={`${plural(report.dataset.leads, 'lead')} · ${num(report.dataset.episodes)} episodes · ${fmtH(report.dataset.hours)} · ${num(report.dataset.operators)} operators`} />
      <Banners />
      <UpdateCard slug={report.slug} onPublished={() => { R.reloadReport(); R.reloadLedger(); }} poolScore={pool ? now : null} />
      <div className="card grid2">
        <div>
          {custOK ? <>
            <span className="eyebrow">Visual diversity on the buyer&apos;s scale · different scenes when at least {R.rule} of 6 differ</span>
            <div className="big">{sc40(now)}<small> / 40</small></div>
            <p>{plural(ks.scenes, 'distinct scene')} across {plural(nLeads, 'lead')} ({plural(eps.length, 'episode')}) · {pct(1 - ks.share)} of the hours are repeats of a scene already in the {pool ? 'pool' : 'set'}.</p>
            <p className="hint">Read it as a band: the line is fitted on {cfg.ground_truth.length} scored deliveries and sits within {cfg.fit_max_err} points of each; held out, within ±{cfg.loo_max_err}.{R.rule !== cfg.rule ? ` Fitted at rule ${cfg.rule}; you are on rule ${R.rule}.` : ''} <Link className="link" href={u('plan')}>Plan the next submission ›</Link></p>
            <p className="hint">Internal score {sc10(stats.score)} / 10 under this rule.</p>
          </> : <>
            <span className="eyebrow">Visual diversity score · custom things</span>
            <div className="big">{sc10(stats.score)}<small> / 10</small></div>
            <p>{plural(stats.scenes, 'distinct scene')} across {plural(eps.length, 'episode')}.</p>
            <p className="hint">The buyer-scale score needs all six things ticked.</p>
          </>}
          <p className="hint">{plural(buckets[0][1], 'scene')} filmed once; the 10 biggest hold {num(S.slice(0, 10).reduce((a, s) => a + s.eps.length, 0))} episodes. Weighted by how often each is filmed, the set is worth about {num(Math.round(stats.eff))} evenly filmed scenes.</p>
          <RulePicker />
          <p className="hint">10 = no scene repeats; 5 = every scene filmed twice; 2 = every scene five times.</p>
        </div>
        <div>{custOK && seq ? <><span className="eyebrow">Hours left at each score on the buyer&apos;s scale</span><PlanChart front={planFrontier(cfg, seq)} scale={cfg.scale} dots={plans.filter((p) => p.by_removal).map((p) => ({ t: p.target, score: p.score_after, hours: p.hours_left, leads: p.leads.length }))} /><p className="hint">Dropping repeats, longest first. Hover a point.</p></>
          : <><span className="eyebrow">Hours kept at each score</span><MenuChart curve={stats.curve} total={hours} /></>}</div>
      </div>

      {custOK && <><h2>Targets on the buyer&apos;s scale <Link className="link" href={u('plan')} style={{ fontSize: 13 }}>Full plan ›</Link></h2>
        <Table rowKey={(p) => p.target} rows={plans} cols={[
          { h: 'Target', f: (p) => <b>{p.target} / 40</b> },
          { h: 'Remove', num: true, f: (p) => (p.already ? 'reached' : p.by_removal ? `${plural(p.leads.length, 'lead')} · ${fmtH(p.hours_removed)}` : <span className="muted">not by removal</span>) },
          { h: 'Hours left', num: true, f: (p) => fmtH(p.hours_left) },
          { h: 'Or add (new scenes)', num: true, f: (p) => (p.add_hours != null ? fmtH(p.add_hours) : '–') },
          { h: '', f: (p) => <Link className="btn sm" href={u(`plan?t=${p.target}`)}>Plan</Link> },
        ]} /></>}

      <h2>The set</h2>
      <div className="grid">
        <Kpi title="Largest scenes" big={num(S.length)} small="scenes">{S.slice(0, 6).map((s) => <BarRow key={s.id} label={s.name} share={s.eps.length / eps.length} val={`${s.eps.length} ep`} href={u(`scenes/${s.id}`)} />)}</Kpi>
        <Kpi title="How often each scene was filmed" big={num(buckets[0][1])} small="filmed once">{buckets.map(([l, n]) => <BarRow key={l} label={l} share={n / S.length} val={num(n)} />)}</Kpi>
        {V && <Kpi title={`Version ${V.number} · ${String(V.snapshot).slice(0, 10)}`} big={fmtH(V.hours_processed)} small="processed this version"><p className="hint">{V.note}</p></Kpi>}
        <Kpi title="Environments" big={num(l1.length)} small="kinds">{l1.slice(0, 6).map((c) => <BarRow key={c.key} label={c.label} share={c.share} val={pct(c.share)} />)}<Link className="link hint" href={u('categories')}>Against the buyer&apos;s targets ›</Link></Kpi>
        <Kpi title="Quality flags" big={num(flagged)} small={`of ${num(eps.length)} episodes`}>{['blurry', 'dark', 'overexposed', 'dropped frames'].map((f) => { const n = eps.filter((e) => e.q.flags.includes(f)).length; return <BarRow key={f} warn label={f} share={n / eps.length} val={num(n)} href={u(`quality?f=${encodeURIComponent(f)}`)} />; })}</Kpi>
      </div>

      {!scope && !pool && <><h2>Diverse batches</h2><p className="hint">For each target /10, the most hours that reach it. Every scene keeps its longest episode. Batches are nested.</p>
        <Table rowKey={(r) => String(r.target)} rows={rows} cols={[
          { h: 'Batch', f: (r) => (r.target === 'all' ? <b>Everything</b> : <b>{r.target} / 10</b>) },
          { h: 'Score reached', num: true, f: (r) => sc10(r.score) },
          { h: 'Episodes', num: true, f: (r) => num(r.episodes) },
          { h: 'Hours', num: true, f: (r) => fmtH(r.hours) },
          { h: 'Share of hours', num: true, f: (r) => pct(r.hours / hours) },
          { h: 'May repeat another scene', num: true, f: (r) => num(eps.filter((e) => (r.target === 'all' || inBatch(e, r as any, g)) && g.pr(e)).length) },
          { h: '', f: (r) => <button className="btn sm" onClick={() => batchCSV(r.target as any)}>CSV</button> },
        ]} /></>}
      <p className="hint" style={{ marginTop: 24 }}>Scored {String(report.built_at).slice(0, 16).replace('T', ' ')} · repeats: {num(repeatsOf(eps, g).length)} · <Link className="link" href={u('method')}>How we scored it ›</Link></p>
    </>
  );
}
