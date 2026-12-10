'use client';
import { useMemo, useState } from 'react';
import { useReport } from '@/components/report-context';
import { Card, Head, Table } from '@/components/ui';
import { api } from '@/lib/client';
import { buyerScore, fmtH, keptShare, num, pct, refit, sc40 } from '@/lib/scoring/core';

const today = () => new Date().toISOString().slice(0, 10);

export default function Method() {
  const R = useReport();
  const { cfg, report, user, ledger, all, gBuyer, eps } = R;
  const admin = user?.role === 'admin';
  const [card, setCard] = useState({ label: '', scored: today(), client: '', src: 'manual', share: '' });
  const [style, setStyle] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // hours-kept share of each recorded submission, at the buyer's rule: the share a new scored card is fitted on
  const recorded = useMemo(() => ledger.submissions.map((s) => {
    const list = all.filter((e) => { const d = ledger.decisions[e.lead]; return d && d.status === 'submitted' && d.n === s.n; });
    return { n: s.n, name: s.name, episodes: list.length, share: list.length ? keptShare(list, gBuyer).share : null };
  }).filter((s) => s.share != null), [ledger, all, gBuyer]);

  const share = card.src === 'manual' ? Number(card.share) / 100 : recorded.find((r) => String(r.n) === card.src)?.share ?? NaN;
  const client = Number(card.client);
  const ready = card.label.trim() && card.client !== '' && client >= 0 && client <= cfg.scale && share > 0 && share <= 1;
  const preview = useMemo(() => (ready ? refit(cfg, [...cfg.ground_truth.filter((g) => g.label.toLowerCase() !== card.label.trim().toLowerCase()), { label: card.label.trim(), scored: card.scored, client, share }]) : null), [ready, cfg, card.label, card.scored, client, share]);
  const nowShare = keptShare(eps, gBuyer).share;

  const send = async (body: unknown, done: string) => {
    setBusy(true); setMsg(null);
    try { await api('/api/model', { body }); await R.reloadReport(); setMsg({ ok: true, text: done }); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };

  const st = cfg.formulas.style;
  return (
    <>
      <Head title="How we scored it" sub="What the pipeline does, and how far to trust it." />
      <Card><ol>
        <li><b>Every episode is described.</b> A vision model reads stills from each video and writes its workspace, layout, objects, tools, materials and workflow (the six things).</li>
        <li><b>Look-alikes are compared.</b> For each candidate pair, a model estimates the chance each of the six things is the same.</li>
        <li><b>Episodes are grouped into scenes by your rule.</b> Two episodes are repeats when fewer than k of the counted things differ (default k = {cfg.rule}). Scenes are the connected groups.</li>
        <li><b>The set is scored.</b> Internal score = 10 × effective number of scenes ÷ episodes: 10 means no repeats, 5 every scene twice.</li>
        <li><b>It is put on the buyer&apos;s scale.</b> Hours left if each scene keeps only its longest episode, as a share of all hours. Score = {cfg.line.a.toFixed(1)} + {cfg.line.b.toFixed(1)} × share, capped at {cfg.scale}, fitted on {cfg.ground_truth.length} scored deliveries (within {cfg.fit_max_err}; held out within {cfg.loo_max_err}).</li>
        <li><b>Diverse batches drop the cheapest repeats first.</b> For each /10 target, repeats are removed where they cost the fewest hours for the score they buy; a scene&apos;s longest episode is never removed.</li>
      </ol></Card>

      <h2>The buyer&apos;s scores against the line</h2>
      <Table rowKey={(r) => r.label} rows={cfg.ground_truth} cols={[
        { h: 'Delivery', f: (r) => <b>{r.label}</b> }, { h: 'Scored', f: (r) => r.scored }, { h: 'Buyer', num: true, f: (r) => sc40(r.client) },
        { h: 'Hours-kept share', num: true, f: (r) => pct(r.share) }, { h: 'Our line', num: true, f: (r) => sc40(buyerScore(cfg, r.share)) },
        { h: 'Miss', num: true, f: (r) => sc40(Math.abs(buyerScore(cfg, r.share) - r.client)) },
        { h: '', hide: !admin, f: (r) => <button className="btn sm" disabled={busy || cfg.ground_truth.length <= 2} onClick={() => { if (window.confirm(`Take "${r.label}" out and re-fit the line?`)) send({ remove: r.label }, `Removed ${r.label}; the line is re-fitted.`); }}>Remove</button> },
      ]} />

      {admin && <>
        <h2>Keep the model current</h2>
        <div className="grid">
          <Card>
            <span className="eyebrow">A new scored card arrived</span>
            <p className="hint">Add the buyer&apos;s visual diversity score for a delivery and the line is re-fitted on all scored deliveries. It changes every submission&apos;s score.</p>
            <div className="row">
              <label className="f">Delivery<input value={card.label} onChange={(e) => setCard({ ...card, label: e.target.value })} placeholder="Batch 7" /></label>
              <label className="f">Scored on<input type="date" value={card.scored} onChange={(e) => setCard({ ...card, scored: e.target.value })} /></label>
              <label className="f">Buyer&apos;s score / {cfg.scale}<input type="number" min={0} max={cfg.scale} step={0.1} value={card.client} onChange={(e) => setCard({ ...card, client: e.target.value })} style={{ width: 90 }} /></label>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <label className="f">Hours-kept share from<select value={card.src} onChange={(e) => setCard({ ...card, src: e.target.value })}>
                <option value="manual">a number I type</option>
                {recorded.map((r) => <option key={r.n} value={String(r.n)}>{r.name} ({pct(r.share!)}, {num(r.episodes)} episodes)</option>)}
              </select></label>
              {card.src === 'manual' && <label className="f">Share %<input type="number" min={0} max={100} step={0.1} value={card.share} onChange={(e) => setCard({ ...card, share: e.target.value })} style={{ width: 90 }} /></label>}
            </div>
            {preview && (preview.ok
              ? <p className="hint">New line: {preview.cfg.line.a.toFixed(1)} + {preview.cfg.line.b.toFixed(1)} × share (now {cfg.line.a.toFixed(1)} + {cfg.line.b.toFixed(1)}). Fits within {preview.cfg.fit_max_err}, held out within {preview.cfg.loo_max_err}. This set would read <b>{sc40(Math.max(0, buyerScore(preview.cfg, nowShare)))}</b> instead of {sc40(Math.max(0, buyerScore(cfg, nowShare)))} / {cfg.scale}.</p>
              : <p className="hint over">{preview.why}</p>)}
            <div className="row" style={{ marginTop: 8 }}><button className="btn primary sm" disabled={busy || !preview?.ok} onClick={() => send({ card: { label: card.label.trim(), scored: card.scored, client, share } }, `Added ${card.label.trim()}; the line is re-fitted.`)}>Add and re-fit the line</button></div>
          </Card>
          <Card>
            <span className="eyebrow">Style quality</span>
            <p className="hint">Style is worth 40 of the {cfg.formulas.total} points and cannot be computed from the footage labels. It is {st.measured ? <>set to <b>{sc40(st.ref)} / 40</b> from {st.from || 'a buyer card'}</> : <>assumed at <b>{sc40(st.ref)} / 40</b></>}. Enter the buyer&apos;s latest style score to use it instead.</p>
            <div className="row" style={{ alignItems: 'flex-end' }}>
              <label className="f">Style score / 40<input type="number" min={0} max={40} step={0.1} value={style} onChange={(e) => setStyle(e.target.value)} style={{ width: 90 }} /></label>
              <button className="btn primary sm" disabled={busy || style === '' || +style < 0 || +style > 40} onClick={() => send({ style: +style, from: `card entered ${today()}` }, 'Style score saved.')}>Use this score</button>
              {st.measured && <button className="btn sm" disabled={busy} onClick={() => send({ style: null }, 'Back to the assumed style score.')}>Go back to the assumed score</button>}
            </div>
          </Card>
        </div>
        {msg && <p className={msg.ok ? 'good' : 'err'}>{msg.text}</p>}
      </>}

      <h2>Versions of this report</h2>
      <Table rowKey={(v: any) => v.number} rows={report.versions.slice().reverse()} cols={[{ h: 'Version', f: (v: any) => <b>{v.number}</b> }, { h: 'Date', f: (v: any) => String(v.snapshot).slice(0, 10) }, { h: 'Episodes', num: true, f: (v: any) => num(v.episodes) }, { h: 'Hours', num: true, f: (v: any) => fmtH(v.hours) }, { h: 'Score /40', num: true, f: (v: any) => sc40(v.score) }, { h: 'What changed', f: (v: any) => v.note }]} />
      <h2>What this does not cover</h2>
      <Card><ul><li>The score is about what the camera sees, not how well the work was done.</li><li>Task and requirements areas of the scorecard are estimates{st.measured ? '' : ', and style is an assumed constant'}.</li><li>Scores in the version table are as published at the time; they are not restated when the line is re-fitted.</li><li>Quality flags are a guide for review, not pass or fail.</li></ul></Card>
    </>
  );
}
