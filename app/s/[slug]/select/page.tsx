'use client';
import Link from 'next/link';
import { useDeferredValue, useMemo, useState } from 'react';
import { useReport, useU } from '@/components/report-context';
import { Banners, Card, Head, Pager, PAGE_N, RulePicker, StatusChip, Table, Thumb, epName } from '@/components/ui';
import { downloadCSV, track } from '@/lib/client';
import { bestHours, diffBar, diffOf, fmtH, HARD_BY, mmss, num, pct, plural, sc40, sceneStatus, scorecard, tkey, withinCaps, type HardBy, type Objective, type Scorecard } from '@/lib/scoring/core';
import type { Episode } from '@/lib/scoring/types';

type Row = { lead: string; eps: Episode[]; e: Episode; dur: number };

// parse pasted ids or a CSV: an include/keep column sets yes/no per row, otherwise the first id-like column is a list
function parseCSV(text: string) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { mode: 'ids' as const, yes: [] as string[], no: [] as string[] };
  const hdr = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, '').toLowerCase());
  const ic = hdr.findIndex((h) => ['include', 'ticked', 'selected', 'keep', 'submit'].includes(h));
  const idc = Math.max(0, hdr.findIndex((h) => ['lead_id', 'lead', 'episode', 'id', 'episode_id'].includes(h)));
  const hasHdr = hdr.some((h) => ['lead_id', 'lead', 'episode', 'id', 'episode_id', 'include'].includes(h));
  if (ic < 0) return { mode: 'ids' as const, yes: lines.slice(hasHdr ? 1 : 0).map((l) => l.split(',')[idc].trim().replace(/^"|"$/g, '')), no: [] };
  const yes: string[] = [], no: string[] = [];
  lines.slice(1).forEach((l) => { const c = l.split(','); const v = (c[ic] || '').trim().replace(/^"|"$/g, '').toLowerCase(); (['yes', 'y', 'true', '1', 'include', 'keep'].includes(v) ? yes : no).push((c[idc] || '').trim()); });
  return { mode: 'column' as const, yes, no };
}

function AreaRow({ a, ref0 }: { a: Scorecard['areas'][number]; ref0?: Scorecard['areas'][number] }) {
  const d = ref0 && a.v != null && ref0.v != null ? a.v - ref0.v : null;
  return <div className="area"><div className="h"><span>{a.name}{!a.exact && <i title="estimated: needs inputs only the buyer has"> ~</i>}</span><span>{a.v == null ? 'n/a' : sc40(a.v)} <span className="muted">/ {a.max}{d != null && Math.abs(d) >= 0.05 ? ` · ${d > 0 ? '+' : ''}${sc40(d)}` : ''}{a.band ? ` · ± ${a.band}` : ''}</span></span></div>
    <div className="track"><i style={{ width: `${a.v == null ? 0 : (100 * a.v) / a.max}%` }} />{ref0?.v != null && <div className="was" style={{ left: `${Math.min(99, (100 * ref0.v) / ref0.max)}%` }} />}</div></div>;
}

export default function Select() {
  const u = useU();
  const R = useReport();
  const { cfg, all, byId, pool, custOK, gBuyer, sel, setSel, ledger } = R;
  const base = useMemo(() => (pool ? all.filter((e) => pool.has(e.id)) : all), [all, pool]);
  const status = useMemo(() => sceneStatus(base, gBuyer), [base, gBuyer]);
  const leadsAll = useMemo(() => { const m = new Map<string, Row>(); for (const e of all) { let r = m.get(e.lead); if (!r) m.set(e.lead, (r = { lead: e.lead, eps: [], e, dur: 0 })); r.eps.push(e); r.dur += e.dur; } m.forEach((r) => { r.eps.sort((a, b) => b.dur - a.dur); r.e = r.eps[0]; }); return m; }, [all]);
  const [f, setF] = useState({ ls: '', l1: '', l2: '', skill: '', diff: '', mdiff: '', op: '', size: '', st: '', q: '' });
  const q = useDeferredValue(f.q);
  const [page, setPage] = useState(1);
  const [best, setBest] = useState({ h: 500, obj: 'overall' as Objective, by: 'cust' as HardBy, hard: '', pct: '' });
  const [msg, setMsg] = useState(''), [paste, setPaste] = useState(''), [upload, setUpload] = useState<{ name: string; mode: string; yes: string[]; no: string[]; bad: string[] } | null>(null);

  const selLeads = useMemo(() => { const s = new Set<string>(); sel.forEach((id) => { const e = byId.get(id); if (e) s.add(e.lead); }); return s; }, [sel, byId]);
  const idIndex = useMemo(() => { const X = new Map<string, string>(); for (const e of all) { [e.lead, `lead_id_${e.lead}`, e.id, e.uuid, `episode_uuid_${e.uuid}`].forEach((k) => X.set(k.toLowerCase(), e.lead)); } Object.entries(ledger.carried).forEach(([l, c]) => c.old.forEach((o) => X.set(o.toLowerCase(), l))); return X; }, [all, ledger]);
  const resolve = (tokens: string[]) => { const ok: string[] = [], bad: string[] = [], leads = new Set<string>(); tokens.map((t) => t.trim()).filter(Boolean).forEach((t) => { const l = idIndex.get(t.toLowerCase()); if (!l) bad.push(t); else if (!leads.has(l)) { leads.add(l); leadsAll.get(l)!.eps.forEach((e) => ok.push(e.id)); } }); return { ok, bad, leads: [...leads] }; };

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase(), out: Row[] = [];
    leadsAll.forEach((r) => {
      const st = R.leadStatus(r.lead);
      if (f.ls === '' && st === 'submitted') return;
      if (f.ls && f.ls !== 'all' && f.ls !== 'carried' && st !== f.ls) return;
      if (f.ls === 'carried' && !ledger.carried[r.lead]) return;
      const any = (fn: (e: Episode) => boolean) => r.eps.some(fn);
      if (f.l1 && !any((e) => tkey(e.l1) === f.l1)) return; if (f.l2 && !any((e) => tkey(e.l2) === f.l2)) return;
      if (f.skill && !any((e) => tkey(e.skill) === f.skill)) return; if (f.diff && !any((e) => tkey(diffOf(e)) === f.diff)) return;
      if (f.mdiff && !any((e) => tkey(e.diff) === f.mdiff)) return; if (f.op && r.e.op !== f.op) return;
      if (f.size && (status.get(r.e.id)?.size || 1) < +f.size) return;
      if (f.st === 'longest' && !any((e) => !!status.get(e.id)?.longest)) return;
      if (f.st === 'repeat' && any((e) => !!status.get(e.id)?.longest)) return;
      if (f.st === 'ticked' && !selLeads.has(r.lead)) return; if (f.st === 'unticked' && selLeads.has(r.lead)) return;
      if (term && !r.lead.toLowerCase().includes(term) && !any((e) => [e.id, e.uuid, e.l1, e.l2, e.l3, e.skill, e.job, e.op, e.card.work_kind, e.card.workspace].join(' ').toLowerCase().includes(term))) return;
      out.push(r);
    });
    return out.sort((a, b) => (status.get(b.e.id)?.size || 0) - (status.get(a.e.id)?.size || 0) || (status.get(a.e.id)?.scene || 0) - (status.get(b.e.id)?.scene || 0) || b.dur - a.dur);
  }, [leadsAll, f, q, status, selLeads, R, ledger]);

  const selEps = useMemo(() => all.filter((e) => sel.has(e.id)), [all, sel]);
  const card = useMemo(() => scorecard(cfg, selEps, gBuyer), [cfg, selEps, gBuyer]);
  const full = useMemo(() => scorecard(cfg, base, gBuyer), [cfg, base, gBuyer]);
  const whole = selEps.length === base.length && base.every((e) => sel.has(e.id));

  if (!custOK) return <><Head title="Select leads" /><Card><p>Selections are scored on the buyer-matched rule: all six things ticked.</p><RulePicker /></Card></>;

  const pick = (ids: Iterable<string>, from: string) => { setSel(new Set(ids), from); track('Report action', { Action: 'Select quick pick', Pick: from }); };
  const tickLead = (l: string, on: boolean) => { const s = new Set(sel); leadsAll.get(l)!.eps.forEach((e) => (on ? s.add(e.id) : s.delete(e.id))); setSel(s, 'select'); };
  const opts = (get: (e: Episode) => string) => { const m = new Map<string, [string, number]>(); all.forEach((e) => { const v = get(e); if (v && v.toLowerCase() !== 'unknown') { const k = tkey(v); m.set(k, [v, (m.get(k)?.[1] || 0) + 1]); } }); return [...m.entries()].sort((a, b) => b[1][1] - a[1][1]).map(([k, [v, n]]) => <option key={k} value={k}>{v} ({num(n)})</option>); };
  const S = ledger.summary;
  const runBest = (hardMode: boolean) => {
    const ids = new Set(shown.map((r) => r.lead));
    if (hardMode) {
      const hardH = +best.hard; if (!(hardH > 0)) { setMsg('Put the hours of hard work first.'); return; }
      const hardIds = new Set(shown.filter((r) => r.eps.some(HARD_BY[best.by])).map((r) => r.lead)), other = new Set([...ids].filter((i) => !hardIds.has(i)));
      const total = +best.pct > 0 ? hardH / (+best.pct / 100) : Math.max(best.h, hardH);
      const r = bestHours(cfg, all, status, [{ leads: hardIds, hours: hardH, hard: true }, { leads: other, hours: total, hard: false }], best.obj, best.by);
      pick(r.ids, `best ${Math.round(total)} h, ${hardH} h hard`);
      setMsg(`${plural(r.leads, 'lead')}, ${fmtH(r.hours)} picked: ${fmtH(r.hard_hours)} of hard work (${Math.round((100 * r.hard_hours) / Math.max(1e-9, r.hours))}% of the pick).`);
    } else {
      const r = bestHours(cfg, all, status, [{ leads: ids, hours: best.h, hard: false }], best.obj, best.by);
      pick(r.ids, `best ${best.h} h`); setMsg(`${plural(r.leads, 'lead')}, ${fmtH(r.hours)} picked from ${num(shown.length)} leads: ${fmtH(r.hard_hours)} of hard work.`);
    }
  };
  const exportCSV = () => {
    const lines: unknown[][] = [['lead_id', 'include', 'status', 'episodes', 'episode_uuids', 'episode_ids', 'minutes', 'environment_l1', 'environment_l2', 'environment_l3', 'skill_group', 'job_family', 'difficulty', 'difficulty_buyer_grading', 'operator', 'scene', 'episodes_in_scene', 'repeat_status']];
    leadsAll.forEach((r) => { const s = status.get(r.e.id), st = R.leadStatus(r.lead); lines.push([r.lead, selLeads.has(r.lead) ? 'yes' : 'no', st, r.eps.length, r.eps.map((e) => e.uuid).join(' '), r.eps.map((e) => e.id).join(' '), (r.dur / 60).toFixed(1), r.e.l1, r.e.l2, r.e.l3, r.e.skill, r.e.job, r.e.diff, r.eps.map((e) => e.fdiff || '').join(' '), r.e.op, s?.sceneN ?? '', s?.size ?? '', st === 'submitted' ? 'submitted' : s?.only ? 'only' : s?.longest ? 'longest' : 'repeat']); });
    downloadCSV(`${R.slug}_selection.csv`, lines);
  };
  const capRows = Object.entries(cfg.caps.next_delivery.l1 || {}).map(([lab, cap]) => { const s = card ? (100 * (card.l1.get(tkey(lab)) || 0)) / card.n : 0; return { lab, cap, s }; });
  const bar = diffBar(cfg);

  return (
    <>
      <Head title="Select leads" sub="Tick leads, get every score for exactly those. Start from a Plan target, a quick pick, a pasted list or an upload. The selection is saved for everyone on this submission." />
      <Banners />
      <div className="selgrid">
        <section className="card" style={{ margin: 0 }}>
          <div className="row">
            <label className="f">Lead status<select value={f.ls} onChange={(e) => setF({ ...f, ls: e.target.value })}><option value="">In the pool ({num(S.pool)})</option><option value="new">New ({num(S.new)})</option><option value="hold">On hold ({num(S.hold)})</option><option value="carried">Evaluated before ({num(S.carried)})</option><option value="submitted">Submitted ({num(S.submitted)})</option><option value="all">Everything</option></select></label>
            {(['l1', 'l2', 'skill'] as const).map((d) => <label key={d} className="f">{{ l1: 'Environment', l2: 'Location', skill: 'Skill' }[d]}<select value={f[d]} onChange={(e) => setF({ ...f, [d]: e.target.value })}><option value="">any</option>{opts((e) => e[d])}</select></label>)}
            <label className="f">Difficulty (buyer&apos;s grading)<select value={f.diff} onChange={(e) => setF({ ...f, diff: e.target.value })}><option value="">any</option>{opts(diffOf)}</select></label>
            <label className="f">Difficulty (your label)<select value={f.mdiff} onChange={(e) => setF({ ...f, mdiff: e.target.value })}><option value="">any</option>{opts((e) => e.diff)}</select></label>
            <label className="f">Scene size<select value={f.size} onChange={(e) => setF({ ...f, size: e.target.value })}><option value="">any</option>{[2, 3, 5, 10].map((n) => <option key={n} value={n}>{n} episodes or more</option>)}</select></label>
            <label className="f">Repeat<select value={f.st} onChange={(e) => setF({ ...f, st: e.target.value })}><option value="">any</option><option value="longest">Longest in its scene</option><option value="repeat">Repeat of a scene</option><option value="ticked">Ticked</option><option value="unticked">Not ticked</option></select></label>
            <label className="f" style={{ flex: 1, minWidth: 200 }}>Search<input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Lead ids, work, places, operators" /></label>
          </div>
          <div className="row" style={{ marginTop: 10 }}><span className="muted">Quick picks</span>
            <button className="btn sm" onClick={() => pick(base.map((e) => e.id), 'everything')}>Everything in the pool</button>
            <button className="btn sm" onClick={() => { const keep = new Set(base.filter((e) => status.get(e.id)?.longest).map((e) => e.lead)); pick(base.filter((e) => keep.has(e.lead)).map((e) => e.id), 'longest per scene'); }}>Longest per scene only</button>
            <button className="btn sm" onClick={() => pick(withinCaps(cfg, base, status), 'within caps')}>Within the buyer&apos;s caps</button>
            <Link className="btn sm" href={u('plan')}>From a Plan target ›</Link>
            <button className="btn sm" onClick={() => pick([], 'select')}>Clear ticks</button>
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <span className="muted">Best</span><input type="number" min={1} step={10} value={best.h} onChange={(e) => setBest({ ...best, h: +e.target.value })} style={{ width: 80 }} aria-label="Hours" />
            <span className="muted">hours for</span><select value={best.obj} onChange={(e) => setBest({ ...best, obj: e.target.value as Objective })}><option value="overall">the overall score</option><option value="visual">visual diversity</option><option value="difficulty">difficulty quality</option></select>
            <span className="muted">hard work by</span><select value={best.by} onChange={(e) => setBest({ ...best, by: e.target.value as HardBy })}><option value="cust">the buyer&apos;s grading</option><option value="own">your label</option><option value="both">both</option></select>
            <button className="btn primary sm" onClick={() => runBest(false)}>Pick</button>
            <span className="muted">or at least</span><input type="number" placeholder="750" value={best.hard} onChange={(e) => setBest({ ...best, hard: e.target.value })} style={{ width: 70 }} aria-label="Hard hours" />
            <span className="muted">h hard as</span><input type="number" placeholder="50" value={best.pct} onChange={(e) => setBest({ ...best, pct: e.target.value })} style={{ width: 60 }} aria-label="Hard share" /><span className="muted">%</span>
            <button className="btn primary sm" onClick={() => runBest(true)}>Pick with this hard share</button>
          </div>
          {msg && <p className="hint">{msg}</p>}
          <details style={{ marginTop: 8 }}><summary className="btn sm">Paste lead ids…</summary>
            <textarea rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Lead ids, episode ids or uuids, one per line or comma separated" />
            <div className="row">{(['add', 'remove', 'only'] as const).map((m) => <button key={m} className="btn sm" onClick={() => { const r = resolve(paste.split(/[\s,;]+/)); const s = m === 'only' ? new Set<string>() : new Set(sel); r.ok.forEach((i) => (m === 'remove' ? s.delete(i) : s.add(i))); setSel(s, 'paste'); setMsg(`${plural(r.leads.length, 'lead')} matched${r.bad.length ? `, ${r.bad.length} not in this submission: ${r.bad.slice(0, 3).join(', ')}` : ''}`); }}>{{ add: 'Tick these', remove: 'Untick these', only: 'Tick only these' }[m]}</button>)}</div>
          </details>
          <details style={{ marginTop: 8 }} open={!!upload}><summary className="btn sm">Upload a list…</summary>
            <p className="hint">Download the template, set include to yes or no per lead, upload it back. A plain list of ids ticks only those.</p>
            <div className="row"><button className="btn sm" onClick={exportCSV}>Download the template (CSV)</button>
              <label className="btn sm">Upload a CSV<input type="file" accept=".csv,.txt" hidden onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; const c = parseCSV(await file.text()); const y = resolve(c.yes), n = resolve(c.no); setUpload({ name: file.name, mode: c.mode, yes: y.ok, no: n.ok, bad: [...y.bad, ...n.bad] }); }} /></label></div>
            {upload && <div className="card"><b>{upload.name}</b><p className="hint">{upload.mode === 'ids' ? `${num(upload.yes.length)} episodes will be ticked, everything else unticked.` : `${num(upload.yes.filter((i) => !sel.has(i)).length)} newly ticked, ${num(upload.no.filter((i) => sel.has(i)).length)} unticked.`}{upload.bad.length ? ` ${upload.bad.length} ids not in this set are ignored.` : ''}</p>
              <div className="row"><button className="btn primary sm" onClick={() => { const s = upload.mode === 'ids' ? new Set(upload.yes) : new Set(sel); if (upload.mode !== 'ids') { upload.yes.forEach((i) => s.add(i)); upload.no.forEach((i) => s.delete(i)); } setSel(s, 'upload'); setUpload(null); }}>Apply</button><button className="btn sm" onClick={() => setUpload(null)}>Cancel</button></div></div>}
          </details>
          <div className="row" style={{ justifyContent: 'space-between', marginTop: 12 }}>
            <span><b>{num(selLeads.size)}</b> <span className="muted">leads ticked · {plural(sel.size, 'episode')} · {fmtH(selEps.reduce((a, e) => a + e.dur, 0) / 3600)}</span><br />
              <span className="hint">{ledger.selection ? `Saved for everyone · ${ledger.selection.by} · ${new Date(ledger.selection.at).toLocaleString('en-GB')}${R.selFrom.startsWith('plan') ? ` · from the ${R.selFrom} / 40` : ''}` : 'No selection saved yet: everything in the pool is ticked'}</span></span>
            <span className="row"><span className="muted">{num(shown.length)} match</span>
              <button className="btn primary sm" onClick={() => { const s = new Set<string>(); shown.forEach((r) => r.eps.forEach((e) => s.add(e.id))); setSel(s, 'select'); }}>Select only these {num(shown.length)}</button>
              <button className="btn sm" onClick={() => { const s = new Set(sel); shown.forEach((r) => r.eps.forEach((e) => s.add(e.id))); setSel(s, 'select'); }}>Add these</button>
              <button className="btn sm" onClick={() => { const s = new Set(sel); shown.forEach((r) => r.eps.forEach((e) => s.delete(e.id))); setSel(s, 'select'); }}>Remove these</button></span>
          </div>
          <Pager total={shown.length} page={page} setPage={setPage} />
          <Table rowKey={(r) => r.lead} rows={shown.slice((page - 1) * PAGE_N, page * PAGE_N)} cols={[
            { h: '', f: (r) => <input type="checkbox" aria-label={`Tick lead ${r.lead}`} checked={selLeads.has(r.lead)} onChange={(e) => tickLead(r.lead, e.target.checked)} /> },
            { h: '', f: (r) => <Thumb e={r.e} w={72} /> },
            { h: 'Lead', f: (r) => <><Link href={u(`episodes/${encodeURIComponent(r.e.id)}`)}><b>{epName(r.e)}</b></Link><div className="sid">{r.lead}</div>{r.eps.length > 1 && <span className="muted">{plural(r.eps.length, 'episode')}</span>}</> },
            { h: 'Length', num: true, f: (r) => mmss(r.dur) },
            { h: 'Place · skill', f: (r) => <>{r.e.l1} › {r.e.l2}<div className="muted">{r.e.skill} · {r.e.diff}</div></> },
            { h: 'Status', f: (r) => <StatusChip lead={r.lead} /> },
            { h: 'Scene', f: (r) => { const s = status.get(r.e.id); if (!s) return <span className="muted">submitted</span>; return <><Link className="link" href={u(`scenes/${s.scene}`)}>Scene {s.sceneN}</Link> <span className="muted">· {s.only ? 'only episode' : s.longest ? `longest of ${s.size}` : `repeat (${s.size} eps)`}</span></>; } },
          ]} />
        </section>
        <aside className="sticky">
          {card && full ? <div className="card" style={{ margin: 0 }}>
            <span className="eyebrow">All scores for the {whole ? (pool ? 'whole pool' : 'whole set') : 'selection'}</span>
            <div className="big">{sc40(card.total)}<small> / 100 overall</small></div>
            {!whole && <p className={card.total - full.total > 0.05 ? 'good' : card.total - full.total < -0.05 ? 'over' : 'muted'}>{Math.abs(card.total - full.total) < 0.05 ? 'same as the whole pool' : `${card.total > full.total ? '+' : ''}${sc40(card.total - full.total)} vs the whole pool`}</p>}
            <p className="hint">The buyer&apos;s scorecard: visual diversity plus nine areas, summed over {cfg.formulas.total} and scaled to 100. Visual diversity alone is <b>{sc40(card.areas[0].v)} / 40</b>.</p>
            <p className="hint">{card.style_measured ? 'Style uses the buyer\'s latest score' : 'Style is an assumed constant'} ({sc40(cfg.formulas.style.ref)} / 40). Without the style area: <b>{sc40(card.total_ex_style)} / 100</b>.</p>
            <p className="hint">{plural(selLeads.size, 'lead')} · {plural(card.n, 'episode')} · {fmtH(card.hours)} · {plural(card.scenes, 'scene')} · {pct(card.share)} of hours kept</p>
            {card.areas.map((a, i) => <AreaRow key={a.key} a={a} ref0={whole ? undefined : full.areas[i]} />)}
            <p className="hint">Difficulty mix {Math.round(card.easy)} / {Math.round(card.med)} / {Math.round(card.hard)} easy / medium / hard (graded from the footage) against the {bar.easy} / {bar.medium} / {100 - bar.easy - bar.medium} bar. Repetitive {pct(card.rep)}. ~ = estimated.</p>
            {capRows.length > 0 && <><span className="eyebrow">Against the caps for this delivery</span>{capRows.map((c) => <div key={c.lab} className="row" style={{ justifyContent: 'space-between' }}><span>{c.lab}</span><span className={c.s > c.cap ? 'over' : 'good'}>{pct(c.s / 100)} <span className="muted">cap {c.cap}%</span></span></div>)}</>}
            <div className="row" style={{ marginTop: 12 }}>
              {!whole && <button className="btn primary sm" onClick={() => { R.setScope(new Set(sel)); track('Report action', { Action: 'Scope set', Episodes: sel.size }); }}>Score the other tabs on this selection</button>}
              {R.scope && <button className="btn sm" onClick={() => R.setScope(null)}>Score the whole pool again</button>}
              <button className="btn sm" onClick={exportCSV}>Download this selection (CSV)</button>
            </div>
          </div> : <Card>Nothing ticked yet. Tick leads, use a quick pick, apply a plan, or upload a list.</Card>}
        </aside>
      </div>
    </>
  );
}
