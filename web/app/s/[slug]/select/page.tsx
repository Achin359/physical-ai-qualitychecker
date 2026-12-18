'use client';
import Link from 'next/link';
import { useCallback, useDeferredValue, useEffect, useState } from 'react';
import type { Area, Select, SelectFilters, SelectionOp, SelectionResult } from '@shared/api';
import { fmtH, mmss, num, pct, plural, sc40 } from '@shared/format';
import { useReport, useU } from '@/components/report';
import { Banners, Card, CsvLink, Head, Loading, Pager, RulePicker, StatusChip, Table, Thumb } from '@/components/ui';
import { api, track } from '@/lib/client';

const NOF: SelectFilters = { ls: '', l1: '', l2: '', skill: '', diff: '', mdiff: '', op: '', size: '', st: '', q: '' };

function AreaRow({ a, ref0 }: { a: Area; ref0?: Area }) {
  const d = ref0 && a.v != null && ref0.v != null ? a.v - ref0.v : null;
  return <div className="area"><div className="h"><span>{a.name}{!a.exact && <i title="estimated: needs inputs only the buyer has"> ~</i>}</span><span>{a.v == null ? 'n/a' : sc40(a.v)} <span className="muted">/ {a.max}{d != null && Math.abs(d) >= 0.05 ? ` · ${d > 0 ? '+' : ''}${sc40(d)}` : ''}{a.band ? ` · ± ${a.band}` : ''}</span></span></div>
    <div className="track"><i style={{ width: `${a.v == null ? 0 : (100 * a.v) / a.max}%` }} />{ref0?.v != null && <div className="was" style={{ left: `${Math.min(99, (100 * ref0.v) / ref0.max)}%` }} />}</div></div>;
}

export default function SelectPage() {
  const u = useU(), R = useReport();
  const [f, setF] = useState<SelectFilters>(NOF);
  const q = useDeferredValue(f.q);
  const [page, setPage] = useState(1);
  const [V, setV] = useState<Select | null>(null), [error, setError] = useState('');
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const [best, setBest] = useState({ h: 500, obj: 'overall' as 'overall' | 'visual' | 'difficulty', by: 'cust' as 'cust' | 'own' | 'both', hard: '', pct: '' });
  const [paste, setPaste] = useState(''), [upload, setUpload] = useState<{ name: string; text: string; preview: NonNullable<SelectionResult['preview']> } | null>(null);
  const filters = { ...f, q };

  const load = useCallback(() => {
    api<Select>(`/api/subs/${R.slug}/select?${R.qs()}`, { body: { filters, page } }).then((d) => { setV(d); setError(''); }).catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [R.slug, R.qs(), JSON.stringify(filters), page, R.rev]);
  useEffect(load, [load]);

  const change = async (op: SelectionOp, label?: string) => {
    setBusy(true); setMsg('');
    try { const r = await api<SelectionResult>(`/api/subs/${R.slug}/selection?${R.qs()}`, { body: op }); setMsg(r.msg); if (label) track('Report action', { Action: 'Select quick pick', Pick: label }); R.bump(); }
    catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  };

  const head = <Head title="Select the leads to send" sub="Tick leads and every score updates for exactly those. Start from the plan, a quick pick, a pasted list or an upload. The selection is saved for everyone on this submission." />;
  if (!V) return <>{head}<Loading error={error} /></>;
  if (!V.cust) return <>{head}<Card><p>Selections are scored on the buyer-matched rule: all six things counted.</p><RulePicker /></Card></>;
  const ro = !V.can_edit, S = V.status_counts, card = V.card, full = V.full, T = V.ticked;
  const sel = (k: keyof SelectFilters, label: string, opts: React.ReactNode) => <label className="f">{label}<select value={f[k]} onChange={(e) => { setF({ ...f, [k]: e.target.value }); setPage(1); }}>{opts}</select></label>;
  const opt = (rows: [string, string, number][]) => [<option key="" value="">any</option>, ...rows.map(([k, v, n]) => <option key={k} value={k}>{v} ({num(n)})</option>)];

  return (
    <>
      {head}
      <Banners scope={V.scope} />
      {ro && <Card className="banner">You can look and score, but changing the shared selection needs the planner role.</Card>}
      <div className="selgrid">
        <section className="card" style={{ margin: 0 }}>
          <details open className="step"><summary><b>1 · Start from a pick</b></summary>
            <div className="row" style={{ marginTop: 6 }}>
              <button className="btn sm" disabled={ro || busy} onClick={() => change({ op: 'pick', kind: 'everything' }, 'everything')}>Everything in the pool</button>
              <button className="btn sm" disabled={ro || busy} onClick={() => change({ op: 'pick', kind: 'longest' }, 'longest')} title="One lead per scene: the one holding its longest episode">Longest per scene only</button>
              <button className="btn sm" disabled={ro || busy} onClick={() => change({ op: 'pick', kind: 'caps' }, 'caps')}>Within the buyer&apos;s caps</button>
              <Link className="btn sm" href={u('plan')}>From a plan target ›</Link>
              <button className="btn sm" disabled={ro || busy} onClick={() => change({ op: 'pick', kind: 'clear' }, 'clear')}>Clear all ticks</button>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <span className="muted">Best</span><input type="number" min={1} step={10} value={best.h} onChange={(e) => setBest({ ...best, h: +e.target.value })} style={{ width: 80 }} aria-label="Hours" />
              <span className="muted">hours for</span><select value={best.obj} onChange={(e) => setBest({ ...best, obj: e.target.value as typeof best.obj })}><option value="overall">the overall score</option><option value="visual">visual diversity</option><option value="difficulty">difficulty quality</option></select>
              <span className="muted">hard work by</span><select value={best.by} onChange={(e) => setBest({ ...best, by: e.target.value as typeof best.by })}><option value="cust">the buyer&apos;s grading</option><option value="own">your label</option><option value="both">both</option></select>
              <button className="btn primary sm" disabled={ro || busy} onClick={() => change({ op: 'best', filters, hours: best.h, obj: best.obj, by: best.by }, 'best')}>Pick</button>
            </div>
            <div className="row" style={{ marginTop: 6 }}>
              <span className="muted">or at least</span><input type="number" placeholder="750" value={best.hard} onChange={(e) => setBest({ ...best, hard: e.target.value })} style={{ width: 70 }} aria-label="Hard hours" />
              <span className="muted">h of hard work making up</span><input type="number" placeholder="50" value={best.pct} onChange={(e) => setBest({ ...best, pct: e.target.value })} style={{ width: 60 }} aria-label="Hard share" /><span className="muted">% of the pick</span>
              <button className="btn sm" disabled={ro || busy || !(+best.hard > 0)} onClick={() => change({ op: 'best', filters, hours: best.h, obj: best.obj, by: best.by, hard: +best.hard, pct: +best.pct || undefined }, 'best hard')}>Pick with this hard share</button>
            </div>
            <p className="hint">Picks use the leads that match the filters below.</p>
          </details>

          <details className="step"><summary><b>2 · Or bring a list</b></summary>
            <textarea rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Lead ids, episode ids or uuids, one per line or comma separated" />
            <div className="row">{(['add', 'remove', 'only'] as const).map((m) => <button key={m} className="btn sm" disabled={ro || busy || !paste.trim()} onClick={() => change({ op: 'ids', text: paste, mode: m }, 'paste')}>{{ add: 'Tick these', remove: 'Untick these', only: 'Tick only these' }[m]}</button>)}</div>
            <p className="hint">Or download the template, set include to yes or no per lead, and upload it back. A plain list of ids ticks only those.</p>
            <div className="row"><CsvLink kind="selection">Download the template (CSV)</CsvLink>
              <label className="btn sm">Upload a CSV<input type="file" accept=".csv,.txt" hidden disabled={ro} onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; const text = await file.text(); try { const r = await api<SelectionResult>(`/api/subs/${R.slug}/selection?${R.qs()}`, { body: { op: 'upload', text, apply: false } }); setUpload({ name: file.name, text, preview: r.preview! }); } catch (x) { setMsg((x as Error).message); } e.target.value = ''; }} /></label></div>
            {upload && <div className="card"><b>{upload.name}</b><p className="hint">{upload.preview.mode === 'ids' ? `${num(upload.preview.tick)} episodes will be ticked, everything else unticked.` : `${num(upload.preview.tick)} newly ticked, ${num(upload.preview.untick)} unticked.`}{upload.preview.unknown ? ` ${upload.preview.unknown} ids not in this set are ignored.` : ''}</p>
              <div className="row"><button className="btn primary sm" disabled={busy} onClick={async () => { await change({ op: 'upload', text: upload.text, apply: true }, 'upload'); setUpload(null); }}>Apply</button><button className="btn sm" onClick={() => setUpload(null)}>Cancel</button></div></div>}
          </details>

          <details open className="step"><summary><b>3 · Adjust lead by lead</b></summary>
            <div className="row" style={{ marginTop: 6 }}>
              {sel('ls', 'Lead status', <><option value="">In the pool ({num(S.pool)})</option><option value="new">New ({num(S.new)})</option><option value="hold">On hold ({num(S.hold)})</option><option value="carried">Evaluated before ({num(S.carried)})</option><option value="submitted">Submitted ({num(S.submitted)})</option><option value="all">Everything</option></>)}
              {sel('l1', 'Environment', opt(V.options.l1))}{sel('l2', 'Location', opt(V.options.l2))}{sel('skill', 'Skill', opt(V.options.skill))}
              {sel('diff', "Difficulty (buyer's grading)", opt(V.options.diff))}{sel('mdiff', 'Difficulty (your label)', opt(V.options.mdiff))}
              {sel('size', 'Scene size', <><option value="">any</option>{[2, 3, 5, 10].map((n) => <option key={n} value={n}>{n} episodes or more</option>)}</>)}
              {sel('st', 'Show', <><option value="">any</option><option value="longest">Longest in its scene</option><option value="repeat">Repeats only</option><option value="ticked">Ticked</option><option value="unticked">Not ticked</option></>)}
              <label className="f" style={{ flex: 1, minWidth: 200 }}>Search<input value={f.q} onChange={(e) => { setF({ ...f, q: e.target.value }); setPage(1); }} placeholder="Lead ids, work, places, operators" /></label>
            </div>
            <div className="row" style={{ justifyContent: 'space-between', marginTop: 10 }}>
              <span className="muted">{num(V.match)} leads match</span>
              <span className="row">
                <button className="btn primary sm" disabled={ro || busy || !V.match} onClick={() => change({ op: 'match', filters, mode: 'only' })}>Tick only these {num(V.match)}</button>
                <button className="btn sm" disabled={ro || busy || !V.match} onClick={() => change({ op: 'match', filters, mode: 'add' })}>Tick these too</button>
                <button className="btn sm" disabled={ro || busy || !V.match} onClick={() => change({ op: 'match', filters, mode: 'remove' })}>Untick these</button></span>
            </div>
            <Pager total={V.match} page={page} setPage={setPage} />
            <Table rowKey={(r) => r.lead} rows={V.rows} empty="No lead matches these filters." cols={[
              { h: '', f: (r) => <input type="checkbox" aria-label={`Tick lead ${r.lead}`} checked={r.ticked} disabled={ro || busy} onChange={(e) => change({ op: 'tick', leads: [r.lead], on: e.target.checked })} /> },
              { h: '', f: (r) => <Thumb e={r.first} w={72} /> },
              { h: 'Lead', f: (r) => <><Link href={u(`episodes/${encodeURIComponent(r.first.id)}`)}><b>{r.first.name}</b></Link><div className="sid">{r.lead}</div>{r.episodes > 1 && <span className="muted">{plural(r.episodes, 'episode')}</span>}</> },
              { h: 'Length', num: true, f: (r) => mmss(r.dur) },
              { h: 'Place · skill', f: (r) => <>{r.first.l1} › {r.first.l2}<div className="muted">{r.first.skill} · {r.first.diff}</div></> },
              { h: 'Status', f: (r) => <StatusChip e={r.first} /> },
              { h: 'Scene', f: (r) => (!r.scene ? <span className="muted">submitted</span> : <><Link className="link" href={u(`scenes/${r.scene.id}`)}>Scene {r.scene.n}</Link> <span className="muted">· {r.scene.only ? 'only episode' : r.scene.longest ? `longest of ${r.scene.size}` : `repeat (${r.scene.size} eps)`}</span></>) },
            ]} />
          </details>
        </section>

        <aside className="sticky">
          {card && full ? <div className="card" style={{ margin: 0 }}>
            <span className="eyebrow">Every score for the {T.whole ? (V.scope.pool ? 'whole pool' : 'whole set') : 'selection'}</span>
            <div className="big">{sc40(card.total)}<small> / 100 overall</small></div>
            {!T.whole && <p className={card.total - full.total > 0.05 ? 'good' : card.total - full.total < -0.05 ? 'over' : 'muted'}>{Math.abs(card.total - full.total) < 0.05 ? 'same as the whole pool' : `${card.total > full.total ? '+' : ''}${sc40(card.total - full.total)} vs the whole pool`}</p>}
            <p className="hint"><b>{num(T.leads)}</b> leads ticked · {plural(T.episodes, 'episode')} · {fmtH(T.hours)} · {plural(card.scenes, 'scene')}</p>
            <p className="hint">{T.saved ? `Saved for everyone by ${T.saved.by}, ${new Date(T.saved.at).toLocaleString('en-GB')}${T.saved.from.startsWith('plan') ? ` · from the ${T.saved.from} / 40` : ''}` : 'Nothing saved yet: everything in the pool counts as ticked.'}</p>
            {msg && <p className="hint good">{msg}</p>}
            {card.areas.map((a, i) => <AreaRow key={a.key} a={a} ref0={T.whole ? undefined : full.areas[i]} />)}
            <p className="hint">The buyer&apos;s scorecard: visual diversity plus nine areas, summed over {V.scale_total} and scaled to 100. {card.style_measured ? 'Style uses the buyer\'s latest score' : 'Style is an assumed constant'} ({sc40(V.style_ref)} / 40); without it: <b>{sc40(card.total_ex_style)} / 100</b>. Difficulty mix {Math.round(card.easy)} / {Math.round(card.med)} / {Math.round(card.hard)} easy / medium / hard against the {V.bar.easy} / {V.bar.medium} / {100 - V.bar.easy - V.bar.medium} bar. Repetitive {pct(card.rep)}. ~ = estimated.</p>
            {V.caps.length > 0 && <><span className="eyebrow">Against the caps for this delivery</span>{V.caps.map((c) => <div key={c.label} className="row" style={{ justifyContent: 'space-between' }}><span>{c.label}</span><span className={c.share > c.cap ? 'over' : 'good'}>{pct(c.share / 100)} <span className="muted">cap {c.cap}%</span></span></div>)}</>}
            <div className="row" style={{ marginTop: 12 }}>
              {!T.whole && !V.scope.scoped && <button className="btn primary sm" onClick={() => { R.setScope(true); track('Report action', { Action: 'Scope set' }); }}>Score the other pages on this selection</button>}
              {V.scope.scoped && <button className="btn sm" onClick={() => R.setScope(false)}>Score the whole pool again</button>}
              <CsvLink kind="selection">Download this selection (CSV)</CsvLink>
            </div>
          </div> : <Card>Nothing ticked yet. Use a pick, apply a plan, or bring a list.{msg && <p className="hint">{msg}</p>}</Card>}
        </aside>
      </div>
    </>
  );
}
