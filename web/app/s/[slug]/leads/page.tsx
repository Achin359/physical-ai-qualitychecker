'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { Leads } from '@shared/api';
import { fmtH, num, pct, plural } from '@shared/format';
import { useReport, useU, useView } from '@/components/report';
import { Card, CsvLink, Head, Kpi, Loading, StatusChip, Table, Thumb } from '@/components/ui';
import { api, fmtWhen, track } from '@/lib/client';

type Recorded = { name: string; matched: number; already: number; unknown_n: number; hold_now: number };

export default function LeadsPage() {
  const u = useU(), R = useReport();
  const { data: V, error } = useView<Leads>('leads');
  const [name, setName] = useState(''), [ids, setIds] = useState(''), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false), [res, setRes] = useState<Recorded | null>(null);
  const [rsc, setRsc] = useState(''), [rscMsg, setRscMsg] = useState(''), [mapMsg, setMapMsg] = useState('');
  const head = <Head title="Leads" sub="One lead is one recording. After each submission, record which leads you sent: they leave the pool, and everything else waits on hold for the next one." />;
  if (!V) return <>{head}<Loading error={error} /></>;
  const S = V.summary, ops = V.can_ops;
  const done = () => { R.bump(); R.reloadMeta(); };
  const record = async () => {
    if (!ids.trim()) { setMsg('Paste or upload the submitted lead ids first.'); return; }
    if (!window.confirm('Mark these leads as submitted? Every other evaluated lead goes on hold.')) return;
    setBusy(true); setMsg('');
    try { const d = await api<Recorded>(`/api/subs/${R.slug}/submitted`, { body: { ids, name } }); setRes(d); setIds(''); setName(''); done(); track('Report action', { Action: 'Submission recorded', Leads: d.matched }); } catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  };
  return (
    <>
      {head}
      <div className="grid">
        <Kpi title="Pool for the next submission" big={num(S.pool)} small="leads"><p className="hint">{fmtH(S.pool_hours)} · {num(S.hold)} on hold, {num(S.new)} new. Overview, Plan and Select score this pool.</p>{S.hold > 0 && <CsvLink kind="leads" extra={{ which: 'hold' }} className="link hint">On-hold list (CSV) ›</CsvLink>}</Kpi>
        <Kpi title="Submitted" big={num(S.submitted)} small="leads"><p className="hint">{fmtH(S.submitted_hours)} in {plural(V.submissions.length, 'submission')}. They stay in the report, out of the pool.</p>{S.submitted > 0 && <CsvLink kind="leads" extra={{ which: 'submitted' }} className="link hint">Submitted list (CSV) ›</CsvLink>}</Kpi>
        <Kpi title="Evaluated before" big={num(V.carried_total)} small="leads"><p className="hint">{V.carried_total ? `${fmtH(V.carried_hours)} already scored in an earlier submission. They start on hold.` : 'None.'}</p>{V.carried_total > 0 && <CsvLink kind="leads" extra={{ which: 'carried' }} className="link hint">List (CSV) ›</CsvLink>}</Kpi>
        <Kpi title="Rescore queue" big={num(V.rescore.length)} small="leads"><p className="hint">{V.rescore.length ? 'Rescored on the next update.' : 'Nothing queued.'}</p></Kpi>
      </div>

      <h2>1 · Record a submission</h2>
      <p className="hint">After you submit, paste or upload the lead ids you sent. Those are marked submitted; every other evaluated lead goes on hold.</p>
      {res && <Card className="banner"><b>{res.name || 'Recorded'}:</b> {plural(res.matched, 'lead')} marked submitted{res.already ? `, ${res.already} already submitted` : ''}{res.unknown_n ? `, ${res.unknown_n} ids not in this submission (ignored)` : ''}. {plural(res.hold_now, 'other lead')} now on hold.</Card>}
      <Card>
        <label className="f">Submission name<input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={`e.g. Submission ${new Date().toLocaleDateString('en-GB')}`} /></label>
        <textarea rows={4} style={{ marginTop: 8 }} value={ids} onChange={(e) => setIds(e.target.value)} placeholder="Lead ids, one per line or comma separated. Episode uuids and ids also work." />
        <div className="row"><label className="btn sm">Upload a list (CSV or TXT)<input type="file" accept=".csv,.txt" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) { const t = await f.text(); setIds(t.split(/\r?\n/).map((l) => l.split(',')[0]).filter((x) => x && !/^lead/i.test(x)).join('\n')); } }} /></label>
          <button className="btn primary sm" disabled={busy || !ops} onClick={record}>{busy ? 'Recording…' : 'Mark these leads as submitted'}</button>{!ops && <span className="hint">Needs the ops role.</span>}<span className="hint err">{msg}</span></div>
      </Card>
      {V.submissions.length > 0 && <Table rowKey={(x) => x.n} rows={V.submissions.slice().reverse()} cols={[
        { h: 'Submission', f: (x) => <b>{x.name}</b> }, { h: 'Recorded', f: (x) => fmtWhen(x.at) }, { h: 'By', f: (x) => x.by },
        { h: 'Leads', num: true, f: (x) => num(x.leads) }, { h: 'Hours', num: true, f: (x) => fmtH(x.hours) }, { h: 'Put on hold', num: true, f: (x) => num(x.held) },
        { h: 'Unknown ids', num: true, f: (x) => num(x.unknown) },
        { h: '', f: (x) => ops && <button className="btn sm" onClick={async () => { if (!window.confirm(`Undo "${x.name}"? Its leads go back on hold.`)) return; await api(`/api/subs/${R.slug}/submitted`, { body: { undo: x.n } }); setRes(null); done(); }}>Undo</button> },
      ]} />}

      <h2>2 · Leads evaluated before</h2><p className="hint">Footage already scored in another submission: matched by the file itself, or from a mapping you upload.</p>
      {V.carried.length ? <Table rowKey={(r) => r.lead} rows={V.carried} href={(r) => u(`episodes/${encodeURIComponent(r.first.id)}`)} cols={[
        { h: '', f: (r) => <Thumb e={r.first} w={72} /> },
        { h: 'Lead', f: (r) => <><b>{r.first.name}</b><div className="sid">{r.lead}</div></> },
        { h: 'Scored before in', f: (r) => r.from }, { h: 'Matched by', f: (r) => (r.via === 'file' ? 'the same file' : 'your mapping') },
        { h: 'Hours then', num: true, f: (r) => (r.hours_before != null ? fmtH(r.hours_before) : '') }, { h: 'Status', f: (r) => <StatusChip e={r.first} /> },
      ]} /> : <p className="hint">None found.</p>}
      {V.carried_total > V.carried.length && <p className="hint">Showing {V.carried.length} of {num(V.carried_total)}; the CSV has them all.</p>}
      <details className="advanced"><summary>Upload a mapping of old episode ids…</summary><p className="hint">CSV columns: old_episode_id, lead_id, episode_uuid.</p>
        <label className="btn sm">Upload a CSV<input type="file" accept=".csv,.txt" hidden disabled={!ops} onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const lines = (await f.text()).split(/\r?\n/).filter((l) => l.trim()); const hdr = /old|lead/i.test(lines[0]); const rows = lines.slice(hdr ? 1 : 0).map((l) => l.split(',').map((c) => c.trim())).map((c) => ({ old: c[0], lead: c[1], uuid: c[2] || '' })); try { const d = await api<{ mapped: number; in_set: number }>(`/api/subs/${R.slug}/mapping`, { body: { rows } }); setMapMsg(`${f.name}: ${d.mapped} rows mapped, ${d.in_set} leads of this submission marked as evaluated before.`); done(); } catch (x) { setMapMsg((x as Error).message); } }} /></label><span className="hint">{mapMsg}</span></details>

      {V.difficulty && <><h2>3 · Difficulty check</h2><p className="hint">The buyer grades difficulty from the footage. Leads you labelled easy or medium that grade hard should be relabelled before the next submission.</p>
        <div className="grid">
          <Kpi title="Your labels" big={pct(V.difficulty.mine.hard)} small="hard"><p className="hint">{pct(V.difficulty.mine.easy)} easy, {pct(V.difficulty.mine.medium)} medium across {plural(V.difficulty.graded, 'lead')}.</p></Kpi>
          <Kpi title="From the footage" big={pct(V.difficulty.footage.hard)} small="hard"><p className="hint">{pct(V.difficulty.footage.easy)} easy, {pct(V.difficulty.footage.medium)} medium by the buyer&apos;s definition.</p></Kpi>
          <Kpi title="To relabel" big={num(V.difficulty.relabel)} small="leads"><p className="hint">{fmtH(V.difficulty.relabel_hours)} labelled easy or medium that grade hard.</p>{V.difficulty.relabel > 0 && <CsvLink kind="difficulty" className="link hint">Relabel list (CSV) ›</CsvLink>}</Kpi>
        </div></>}

      <h2>Changes and rescoring</h2>
      {V.changes.length ? <Table rowKey={(c) => `${c.lead}-${c.at}-${c.kind}`} rows={V.changes} cols={[
        { h: 'Lead', f: (c) => <span className="sid">{c.lead}</span> }, { h: 'What', f: (c) => (c.kind === 'removed' ? 'Removed from the folders' : c.kind === 'rescore' ? 'Rescored on request' : 'Episodes replaced') },
        { h: 'Update', num: true, f: (c) => `v${c.version}` }, { h: 'When', f: (c) => fmtWhen(c.at) },
      ]} /> : <p className="hint">No lead has changed since the first run.</p>}
      <Card><span className="eyebrow">Rescore leads</span>
        <textarea rows={3} value={rsc} onChange={(e) => setRsc(e.target.value)} placeholder="Lead ids to rescore on the next update" />
        <div className="row"><button className="btn sm" disabled={!ops || !rsc.trim()} onClick={async () => { try { const d = await api<{ queued: number; unknown_n: number }>(`/api/subs/${R.slug}/rescore`, { body: { ids: rsc } }); setRscMsg(`${plural(d.queued, 'lead')} queued${d.unknown_n ? `, ${d.unknown_n} ids not in this submission` : ''}. Run an update on the Overview.`); setRsc(''); done(); } catch (e) { setRscMsg((e as Error).message); } }}>Queue for rescoring</button><span className="hint">{rscMsg}</span></div>
        {V.rescore.length > 0 && <p className="hint">Queued: {V.rescore.slice(0, 12).join(', ')}{V.rescore.length > 12 ? ` and ${V.rescore.length - 12} more` : ''}. <Link className="link" href={u('')}>Go to the Overview ›</Link></p>}
      </Card>
    </>
  );
}
