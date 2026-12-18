'use client';
import { useEffect, useState } from 'react';
import type { Method } from '@shared/api';
import { fmtH, num, pct, sc40 } from '@shared/format';
import { useReport, useView } from '@/components/report';
import { Card, Head, Loading, Table } from '@/components/ui';
import { api } from '@/lib/client';

const today = () => new Date().toISOString().slice(0, 10);
type Preview = { line: { a: number; b: number }; fit_max_err: number; loo_max_err: number; score_now: number | null; score_active: number | null };

export default function MethodPage() {
  const R = useReport();
  const { data: V, error } = useView<Method>('method');
  const [card, setCard] = useState({ label: '', scored: today(), client: '', src: 'manual', share: '' });
  const [style, setStyle] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pv, setPv] = useState<Preview | null>(null), [pvErr, setPvErr] = useState('');

  const share = !V ? NaN : card.src === 'manual' ? Number(card.share) / 100 : V.recorded.find((r) => String(r.n) === card.src)?.share ?? NaN;
  const client = Number(card.client);
  const ready = !!V && !!card.label.trim() && card.client !== '' && client >= 0 && client <= V.scale && share > 0 && share <= 1;
  useEffect(() => {
    if (!ready || !V?.admin) { setPv(null); setPvErr(''); return; }
    const t = setTimeout(() => api<Preview>('/api/model/preview', { body: { card: { label: card.label.trim(), scored: card.scored, client, share }, slug: R.slug } }).then((d) => { setPv(d); setPvErr(''); }).catch((e) => { setPv(null); setPvErr(e.message); }), 300);
    return () => clearTimeout(t);
  }, [ready, V?.admin, card.label, card.scored, client, share, R.slug]);

  if (!V) return <><Head title="How we scored it" /><Loading error={error} /></>;
  const send = async (body: unknown, done: (r: Record<string, unknown>) => string) => {
    setBusy(true); setMsg(null);
    try { const r = await api<Record<string, unknown>>('/api/model', { body }); R.reloadMeta(); R.bump(); setMsg({ ok: true, text: done(r) }); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };
  const M = V.model, ours = M.family === 'ours';
  return (
    <>
      <Head title="How we scored it" sub="What the pipeline does, which model turns it into the buyer's score, and how far to trust it." />
      <Card><ol>
        <li><b>Every episode is described.</b> A vision model reads stills from each video and writes down six things: workspace, layout, objects, tools, materials and workflow.</li>
        <li><b>Look-alikes are compared.</b> For each close pair, a model estimates how likely each of the six things is the same.</li>
        <li><b>Episodes are grouped into scenes.</b> Two episodes are repeats when fewer than {V.rule} of the counted things differ. Scenes are the connected groups.</li>
        <li><b>The set is put on the buyer&apos;s scale.</b> We take the share of hours left if each scene keeps only its longest episode, and a straight line fitted on the buyer&apos;s past scores turns it into points out of {V.scale}.</li>
        <li><b>Diverse batches drop the cheapest repeats first.</b> For each target, repeats go where they cost the fewest hours for the points they buy. A scene&apos;s longest episode is never removed.</li>
      </ol></Card>

      <h2>Model versions</h2>
      <p className="hint">Each version is a line fitted on a set of the buyer&apos;s scored deliveries. The active one drives every score in the app; the Overview shows what each would say. <b>Formant</b> versions match the buyer-side reference; <b>Ours</b> versions are re-fitted here as new scored cards arrive.</p>
      <Table rowKey={(v) => v.id} rows={V.versions} cols={[
        { h: 'Version', f: (v) => <><b>{v.name}</b>{v.active && <span className="chip ok" style={{ marginLeft: 6 }}>in use</span>}<div className="muted">{v.note}</div></> },
        { h: 'Family', f: (v) => (v.family === 'formant' ? 'Formant' : 'Ours') },
        { h: 'Applies to', f: (v) => (v.scope === 'hard' ? 'hard-graded work only' : 'the whole set') },
        { h: 'Deliveries', num: true, f: (v) => num(v.deliveries) },
        { h: 'Fit within', num: true, f: (v) => sc40(v.fit_max_err) },
        { h: 'Held out within', num: true, f: (v) => sc40(v.loo_max_err) },
        { h: 'Added', f: (v) => `${v.created_at.slice(0, 10)}${v.created_by ? ` · ${v.created_by}` : ''}` },
        { h: '', hide: !V.admin, f: (v) => (!v.active && v.scope === 'all' ? <button className="btn sm" disabled={busy} onClick={() => { if (window.confirm(`Use ${v.name} for every score?`)) send({ activate: v.id }, () => `${v.name} is now in use.`); }}>Use this version</button> : null) },
      ]} />
      <p className="hint">Held out = the worst miss when each delivery is left out of the fit and predicted. It is the honest error bar: expect the real score within about ± {sc40(M.loo_max_err)} of ours.</p>

      <h2>The buyer&apos;s scores against {M.name}</h2>
      <Table rowKey={(r) => r.label} rows={V.ground_truth} cols={[
        { h: 'Delivery', f: (r) => <b>{r.label}</b> }, { h: 'Scored', f: (r) => r.scored }, { h: 'Buyer', num: true, f: (r) => sc40(r.client) },
        { h: 'Hours-kept share', num: true, hide: !V.admin, f: (r) => (r.share == null ? '' : pct(r.share)) },
        { h: 'Our line', num: true, f: (r) => sc40(r.line) }, { h: 'Miss', num: true, f: (r) => sc40(r.miss) },
        { h: '', hide: !V.admin || !ours, f: (r) => <button className="btn sm" disabled={busy || V.ground_truth.length <= 2} onClick={() => { if (window.confirm(`Take "${r.label}" out and fit a new Ours version?`)) send({ remove: r.label }, (x) => `Fitted ${x.created}; ${x.active} is in use.`); }}>Remove</button> },
      ]} />
      {V.admin && V.line && <p className="hint">Admin only: line = {V.line.a.toFixed(4)} + {V.line.b.toFixed(4)} × share. This set&apos;s share now: {pct(V.share_now)}.</p>}

      {V.admin && <>
        <h2>Keep the model current</h2>
        <div className="grid">
          <Card>
            <span className="eyebrow">A new scored card arrived</span>
            <p className="hint">Add the buyer&apos;s visual diversity score for a delivery. This fits a new <b>Ours</b> version from the latest Ours plus this card. {ours ? 'Ours is in use, so the new version takes over.' : `${M.name} stays in use until you switch.`}</p>
            <div className="row">
              <label className="f">Delivery<input value={card.label} onChange={(e) => setCard({ ...card, label: e.target.value })} placeholder="Batch 7" /></label>
              <label className="f">Scored on<input type="date" value={card.scored} onChange={(e) => setCard({ ...card, scored: e.target.value })} /></label>
              <label className="f">Buyer&apos;s score / {V.scale}<input type="number" min={0} max={V.scale} step={0.1} value={card.client} onChange={(e) => setCard({ ...card, client: e.target.value })} style={{ width: 90 }} /></label>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <label className="f">Hours-kept share from<select value={card.src} onChange={(e) => setCard({ ...card, src: e.target.value })}>
                <option value="manual">a number I type</option>
                {V.recorded.map((r) => <option key={r.n} value={String(r.n)}>{r.name} ({pct(r.share)}, {num(r.episodes)} episodes)</option>)}
              </select></label>
              {card.src === 'manual' && <label className="f">Share %<input type="number" min={0} max={100} step={0.1} value={card.share} onChange={(e) => setCard({ ...card, share: e.target.value })} style={{ width: 90 }} /></label>}
            </div>
            {pv && <p className="hint">New Ours line fits within {sc40(pv.fit_max_err)}, held out within {sc40(pv.loo_max_err)}. This set would read <b>{pv.score_now == null ? '–' : sc40(pv.score_now)}</b> against {pv.score_active == null ? '–' : sc40(pv.score_active)} / {V.scale} with {M.name}.</p>}
            {pvErr && <p className="hint over">{pvErr}</p>}
            <div className="row" style={{ marginTop: 8 }}><button className="btn primary sm" disabled={busy || !pv} onClick={() => send({ card: { label: card.label.trim(), scored: card.scored, client, share } }, (x) => `Fitted ${x.created}; ${x.active} is in use.`)}>Add and fit a new version</button></div>
          </Card>
          <Card>
            <span className="eyebrow">Style quality</span>
            <p className="hint">Style is worth 40 of the {V.total_points} points and cannot be measured from the footage labels. It is {V.style.measured ? <>set to <b>{sc40(V.style.ref)} / 40</b> from {V.style.from || 'a buyer card'}</> : <>assumed at <b>{sc40(V.style.ref)} / 40</b></>}. Enter the buyer&apos;s latest style score to use it instead.</p>
            <div className="row" style={{ alignItems: 'flex-end' }}>
              <label className="f">Style score / 40<input type="number" min={0} max={40} step={0.1} value={style} onChange={(e) => setStyle(e.target.value)} style={{ width: 90 }} /></label>
              <button className="btn primary sm" disabled={busy || style === '' || +style < 0 || +style > 40} onClick={() => send({ style: +style, from: `card entered ${today()}` }, () => 'Style score saved.')}>Use this score</button>
              {V.style.measured && <button className="btn sm" disabled={busy} onClick={() => send({ style: null }, () => 'Back to the assumed style score.')}>Go back to the assumed score</button>}
            </div>
          </Card>
        </div>
      </>}
      {msg && <p className={msg.ok ? 'good' : 'err'}>{msg.text}</p>}

      <h2>Versions of this report</h2>
      <Table rowKey={(v) => v.number} rows={V.report_versions} cols={[{ h: 'Version', f: (v) => <b>{v.number}</b> }, { h: 'Date', f: (v) => v.snapshot.slice(0, 10) }, { h: 'Episodes', num: true, f: (v) => num(v.episodes) }, { h: 'Hours', num: true, f: (v) => fmtH(v.hours) }, { h: 'Score /40', num: true, f: (v) => (v.score == null ? '–' : sc40(v.score)) }, { h: 'What changed', f: (v) => v.note }]} />
      <h2>What this does not cover</h2>
      <Card><ul><li>The score is about what the camera sees, not how well the work was done.</li><li>Task and requirements areas of the scorecard are estimates{V.style.measured ? '' : ', and style is an assumed constant'}.</li><li>Scores in the version table are as published at the time; they are not restated when the model changes.</li><li>Quality flags are a guide for review, not pass or fail.</li></ul></Card>
    </>
  );
}
