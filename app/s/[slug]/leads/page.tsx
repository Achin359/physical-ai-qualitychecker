'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useReport, useU } from '@/components/report-context';
import { Card, Head, Kpi, StatusChip, Table, Thumb, epName } from '@/components/ui';
import { api, downloadCSV, fmtWhen, track } from '@/lib/client';
import { fmtH, num, pct, plural, tkey } from '@/lib/scoring/core';

export default function Leads() {
  const u = useU();
  const R = useReport();
  const { ledger, all, slug, reloadLedger, leadStatus, user } = R;
  const S = ledger.summary;
  const [name, setName] = useState(''), [ids, setIds] = useState(''), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false), [res, setRes] = useState<any>(null);
  const [rsc, setRsc] = useState(''), [rscMsg, setRscMsg] = useState(''), [mapMsg, setMapMsg] = useState('');
  const leads = useMemo(() => { const m = new Map<string, typeof all>(); all.forEach((e) => m.set(e.lead, [...(m.get(e.lead) || []), e])); m.forEach((l) => l.sort((a, b) => b.dur - a.dur)); return m; }, [all]);
  const hoursOf = (ls: string[]) => ls.reduce((a, l) => a + (leads.get(l) || []).reduce((b, e) => b + e.dur, 0), 0) / 3600;
  const carried = Object.entries(ledger.carried).filter(([l]) => leads.has(l));
  const graded = [...leads.entries()].filter(([l, eps]) => eps[0].fdiff && leadStatus(l) !== 'submitted');
  const relabel = graded.filter(([, eps]) => tkey(eps[0].fdiff) === 'hard' && tkey(eps[0].diff) !== 'hard').sort((a, b) => hoursOf([b[0]]) - hoursOf([a[0]]));
  const mix = (get: (e: (typeof all)[number]) => string | null) => { const c = { easy: 0, medium: 0, hard: 0 } as Record<string, number>; graded.forEach(([, eps]) => { const k = tkey(get(eps[0])); if (k in c) c[k]++; }); const n = graded.length || 1; return { easy: c.easy / n, medium: c.medium / n, hard: c.hard / n }; };
  const mm = mix((e) => e.diff), fm = mix((e) => e.fdiff);
  const canOps = user && ['ops', 'admin'].includes(user.role);
  const csv = (which: string) => {
    if (which === 'difficulty') { downloadCSV(`${slug}_difficulty-relabel.csv`, [['lead_id', 'episode_uuids', 'your_difficulty', 'footage_difficulty', 'what_makes_it_hard', 'environment_l1', 'environment_l2', 'skill_group', 'minutes', 'operator'], ...relabel.map(([l, eps]) => [l, eps.map((e) => e.uuid).join(' '), eps[0].diff, eps[0].fdiff, eps[0].fmoment, eps[0].l1, eps[0].l2, eps[0].skill, (hoursOf([l]) * 60).toFixed(1), eps[0].op])]); return; }
    const ls = which === 'carried' ? carried.map(([l]) => l) : [...leads.keys()].filter((l) => leadStatus(l) === which);
    downloadCSV(`${slug}_leads-${which}.csv`, [['lead_id', 'status', 'evaluated_before_in', 'matched_by', 'old_episode_ids', 'episodes', 'episode_uuids', 'minutes', 'environment_l1', 'environment_l2', 'environment_l3', 'skill_group', 'job_family', 'difficulty', 'operator'],
      ...ls.map((l) => { const eps = leads.get(l)!, c = ledger.carried[l]; return [l, leadStatus(l), c?.from || '', c?.via || '', (c?.old || []).join(' '), eps.length, eps.map((e) => e.uuid).join(' '), (hoursOf([l]) * 60).toFixed(1), eps[0].l1, eps[0].l2, eps[0].l3, eps[0].skill, eps[0].job, eps[0].diff, eps[0].op]; })]);
    track('Report action', { Action: 'Downloaded leads CSV', Which: which });
  };
  const record = async () => {
    if (!ids.trim()) { setMsg('Paste or upload the submitted lead ids first.'); return; }
    if (!window.confirm('Mark these leads as submitted? Every other evaluated lead goes on hold.')) return;
    setBusy(true); setMsg('');
    try { const d = await api(`/api/subs/${slug}/submitted`, { body: { ids, name } }); setRes(d); setIds(''); setName(''); await reloadLedger(); track('Report action', { Action: 'Submission recorded', Leads: d.matched }); } catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  };
  return (
    <>
      <Head title="Leads" sub={`One lead is one recording. Decide per lead: submitted, or on hold for the next submission. ${plural(leads.size, 'lead')} here.`} />
      <div className="grid">
        <Kpi title="Pool for the next submission" big={num(S.pool)} small="leads"><p className="hint">{fmtH(S.pool_hours)} · {num(S.hold)} on hold, {num(S.new)} new. Overview, Plan and Select score this pool.</p>{S.hold > 0 && <span className="link hint" onClick={() => csv('hold')}>On-hold list (CSV) ›</span>}</Kpi>
        <Kpi title="Submitted" big={num(S.submitted)} small="leads"><p className="hint">{fmtH(S.submitted_hours)} in {plural(ledger.submissions.length, 'submission')}. They stay in the report, out of the pool.</p>{S.submitted > 0 && <span className="link hint" onClick={() => csv('submitted')}>Submitted list (CSV) ›</span>}</Kpi>
        <Kpi title="Evaluated before" big={num(carried.length)} small="leads"><p className="hint">{carried.length ? `${fmtH(hoursOf(carried.map(([l]) => l)))} already scored in an earlier submission. They start on hold.` : 'None.'}</p>{carried.length > 0 && <span className="link hint" onClick={() => csv('carried')}>List (CSV) ›</span>}</Kpi>
        <Kpi title="Rescore queue" big={num(ledger.rescore.length)} small="leads"><p className="hint">{ledger.rescore.length ? 'Rescored on the next update.' : 'Nothing queued.'}</p></Kpi>
      </div>

      <h2>Record a submission</h2>
      <p className="hint">After you submit, paste or upload the lead ids you sent. Those are marked submitted; every other evaluated lead goes on hold.</p>
      {res && <Card className="banner"><b>{res.name || 'Recorded'}:</b> {plural(res.matched, 'lead')} marked submitted{res.already ? `, ${res.already} already submitted` : ''}{res.unknown_n ? `, ${res.unknown_n} ids not in this submission (ignored)` : ''}. {plural(res.hold_now, 'other lead')} now on hold.</Card>}
      <Card>
        <label className="f">Submission name<input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={`e.g. Submission ${new Date().toLocaleDateString('en-GB')}`} /></label>
        <textarea rows={4} style={{ marginTop: 8 }} value={ids} onChange={(e) => setIds(e.target.value)} placeholder="Lead ids, one per line or comma separated. Episode uuids and ids also work." />
        <div className="row"><label className="btn sm">Upload a list (CSV or TXT)<input type="file" accept=".csv,.txt" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) { const t = await f.text(); setIds(t.split(/\r?\n/).map((l) => l.split(',')[0]).filter((x) => x && !/^lead/i.test(x)).join('\n')); } }} /></label>
          <button className="btn primary sm" disabled={busy || !canOps} onClick={record}>{busy ? 'Recording…' : 'Mark these leads as submitted'}</button>{!canOps && <span className="hint">Needs the ops role.</span>}<span className="hint err">{msg}</span></div>
      </Card>
      {ledger.submissions.length > 0 && <Table rowKey={(x) => x.n} rows={ledger.submissions.slice().reverse()} cols={[
        { h: 'Submission', f: (x) => <b>{x.name}</b> }, { h: 'Recorded', f: (x) => fmtWhen(x.at) }, { h: 'By', f: (x) => x.by },
        { h: 'Leads', num: true, f: (x) => num(x.leads) }, { h: 'Hours', num: true, f: (x) => fmtH(x.hours) }, { h: 'Put on hold', num: true, f: (x) => num(x.held) },
        { h: 'Unknown ids', num: true, f: (x) => num(x.unknown.length) },
        { h: '', f: (x) => canOps && <button className="btn sm" onClick={async () => { if (!window.confirm(`Undo "${x.name}"? Its leads go back on hold.`)) return; await api(`/api/subs/${slug}/submitted`, { body: { undo: x.n } }); setRes(null); await reloadLedger(); }}>Undo</button> },
      ]} />}

      <h2>Evaluated before</h2><p className="hint">Leads whose footage was already scored in another submission: matched by the file itself, or from a mapping you upload.</p>
      {carried.length ? <Table rowKey={([l]) => l} rows={carried.slice(0, 200)} href={([l]) => u(`episodes/${encodeURIComponent(leads.get(l)![0].id)}`)} cols={[
        { h: '', f: ([l]) => <Thumb e={leads.get(l)![0]} w={72} /> },
        { h: 'Lead', f: ([l]) => <><b>{epName(leads.get(l)![0])}</b><div className="sid">{l}</div></> },
        { h: 'Scored before in', f: ([, c]) => c.from }, { h: 'Matched by', f: ([, c]) => (c.via === 'file' ? 'the same file' : 'your mapping') },
        { h: 'Hours then', num: true, f: ([, c]) => (c.hours_before != null ? fmtH(c.hours_before) : '') }, { h: 'Status', f: ([l]) => <StatusChip lead={l} /> },
      ]} /> : <p className="hint">None found.</p>}
      {carried.length > 200 && <p className="hint">Showing 200 of {num(carried.length)}; the CSV has them all.</p>}
      <details><summary className="btn sm">Upload a mapping…</summary><p className="hint">CSV columns: old_episode_id, lead_id, episode_uuid.</p>
        <label className="btn sm">Upload a CSV<input type="file" accept=".csv,.txt" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const lines = (await f.text()).split(/\r?\n/).filter((l) => l.trim()); const hdr = /old|lead/i.test(lines[0]); const rows = lines.slice(hdr ? 1 : 0).map((l) => l.split(',').map((c) => c.trim())).map((c) => ({ old: c[0], lead: c[1], uuid: c[2] || '' })); try { const d = await api(`/api/subs/${slug}/mapping`, { body: { rows } }); setMapMsg(`${f.name}: ${d.mapped} rows mapped, ${d.in_set} leads of this submission marked as evaluated before.`); await reloadLedger(); } catch (x) { setMapMsg((x as Error).message); } }} /></label><span className="hint">{mapMsg}</span></details>

      {graded.length > 0 && <><h2>Difficulty check</h2><p className="hint">The buyer grades difficulty from the footage. Leads labelled easy or medium that grade hard should be relabelled before the next submission.</p>
        <div className="grid">
          <Kpi title="Your labels" big={pct(mm.hard)} small="hard"><p className="hint">{pct(mm.easy)} easy, {pct(mm.medium)} medium across {plural(graded.length, 'lead')}.</p></Kpi>
          <Kpi title="From the footage" big={pct(fm.hard)} small="hard"><p className="hint">{pct(fm.easy)} easy, {pct(fm.medium)} medium by the buyer&apos;s definition.</p></Kpi>
          <Kpi title="To relabel" big={num(relabel.length)} small="leads"><p className="hint">{fmtH(hoursOf(relabel.map(([l]) => l)))} labelled easy or medium that grade hard.</p>{relabel.length > 0 && <span className="link hint" onClick={() => csv('difficulty')}>Relabel list (CSV) ›</span>}</Kpi>
        </div></>}

      <h2>Changes and rescoring</h2>
      {ledger.changes.length ? <Table rowKey={(c) => `${c.lead}-${c.at}-${c.kind}`} rows={ledger.changes.slice(0, 100)} cols={[
        { h: 'Lead', f: (c) => <span className="sid">{c.lead}</span> }, { h: 'What', f: (c) => (c.kind === 'removed' ? 'Removed from the folders' : c.kind === 'rescore' ? 'Rescored on request' : 'Episodes replaced') },
        { h: 'Update', num: true, f: (c) => `v${c.version}` }, { h: 'When', f: (c) => fmtWhen(c.at) },
      ]} /> : <p className="hint">No lead has changed since the first run.</p>}
      <Card><span className="eyebrow">Rescore leads</span>
        <textarea rows={3} value={rsc} onChange={(e) => setRsc(e.target.value)} placeholder="Lead ids to rescore on the next update" />
        <div className="row"><button className="btn sm" disabled={!canOps} onClick={async () => { try { const d = await api(`/api/subs/${slug}/rescore`, { body: { ids: rsc } }); setRscMsg(`${plural(d.queued, 'lead')} queued${d.unknown_n ? `, ${d.unknown_n} ids not in this submission` : ''}. Run an update on the Overview.`); setRsc(''); await reloadLedger(); } catch (e) { setRscMsg((e as Error).message); } }}>Queue for rescoring</button><span className="hint">{rscMsg}</span></div>
        {ledger.rescore.length > 0 && <p className="hint">Queued: {ledger.rescore.slice(0, 12).join(', ')}{ledger.rescore.length > 12 ? ` and ${ledger.rescore.length - 12} more` : ''}. <Link className="link" href={u('')}>Go to the Overview ›</Link></p>}
      </Card>
    </>
  );
}
