'use client';
import { useReport } from '@/components/report-context';
import { Card, Head, Table } from '@/components/ui';
import { buyerScore, fmtH, num, pct, sc40 } from '@/lib/scoring/core';

export default function Method() {
  const { cfg, report } = useReport();
  return (
    <>
      <Head title="How we scored it" sub="What the pipeline does, and how far to trust it." />
      <Card><ol>
        <li><b>Every episode is described.</b> A vision model reads stills from each video and writes its workspace, layout, objects, tools, materials and workflow (the six things). In this build a mock pipeline generates them deterministically.</li>
        <li><b>Look-alikes are compared.</b> For each pair in the same location, a model estimates the chance each of the six things is the same.</li>
        <li><b>Episodes are grouped into scenes by your rule.</b> Two episodes are repeats when fewer than k of the counted things differ (default k = {cfg.rule}). Scenes are the connected groups.</li>
        <li><b>The set is scored.</b> Internal score = 10 × effective number of scenes ÷ episodes: 10 means no repeats, 5 every scene twice.</li>
        <li><b>It is put on the buyer&apos;s scale.</b> Hours left if each scene keeps only its longest episode, as a share of all hours. Score = {cfg.line.a.toFixed(1)} + {cfg.line.b.toFixed(1)} × share, capped at {cfg.scale}, fitted on {cfg.ground_truth.length} scored deliveries (within {cfg.fit_max_err}; held out within {cfg.loo_max_err}).</li>
      </ol></Card>
      <h2>The buyer&apos;s scores against the line</h2>
      <Table rowKey={(r) => r.label} rows={cfg.ground_truth} cols={[{ h: 'Delivery', f: (r) => <b>{r.label}</b> }, { h: 'Scored', f: (r) => r.scored }, { h: 'Buyer', num: true, f: (r) => sc40(r.client) }, { h: 'Hours-kept share', num: true, f: (r) => pct(r.share) }, { h: 'Our line', num: true, f: (r) => sc40(buyerScore(cfg, r.share)) }]} />
      <h2>Versions of this report</h2>
      <Table rowKey={(v: any) => v.number} rows={report.versions.slice().reverse()} cols={[{ h: 'Version', f: (v: any) => <b>{v.number}</b> }, { h: 'Date', f: (v: any) => String(v.snapshot).slice(0, 10) }, { h: 'Episodes', num: true, f: (v: any) => num(v.episodes) }, { h: 'Hours', num: true, f: (v: any) => fmtH(v.hours) }, { h: 'Score /40', num: true, f: (v: any) => sc40(v.score) }, { h: 'What changed', f: (v: any) => v.note }]} />
      <h2>What this does not cover</h2>
      <Card><ul><li>The score is about what the camera sees, not how well the work was done.</li><li>Task, requirements and style areas of the scorecard are estimates.</li><li>Quality flags are a guide for review, not pass or fail.</li></ul></Card>
    </>
  );
}
