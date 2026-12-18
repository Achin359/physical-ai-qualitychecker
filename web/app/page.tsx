'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { HostCard } from '@/components/update-card';
import { api } from '@/lib/client';
import { fmtH, num, plural, sc40 } from '@shared/format';

export default function Home() {
  const [subs, setSubs] = useState<any>(null);
  const [usage, setUsage] = useState<any>(null);
  const [bucket, setBucket] = useState(''), [name, setName] = useState(''), [folders, setFolders] = useState<any[] | null>(null), [picked, setPicked] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  const load = useCallback(() => { api('/api/subs').then(setSubs).catch((e) => setMsg(e.message)); api('/api/usage').then(setUsage).catch(() => {}); }, []);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);
  const list = async () => { setMsg(''); setFolders(null); setPicked(new Set()); try { const d = await api(`/api/buckets/${encodeURIComponent(bucket.trim())}/folders`); if (d.error) setMsg(d.error); setFolders(d.folders || []); } catch (e) { setMsg((e as Error).message); } };
  const create = async () => { setBusy(true); setMsg(''); try { const d = await api('/api/subs', { body: { name, sources: [{ bucket: bucket.trim(), prefixes: [...picked] }] } }); location.href = `/s/${d.slug}/`; } catch (e) { setMsg((e as Error).message); setBusy(false); } };
  const U = usage, used = subs?.used_folders || {};
  return (
    <div className="wrap">
      <h1>Submissions</h1><p className="muted">Each submission is one scored set of folders. Open one for its report, or create a new one from a bucket.</p>
      <div className="steps"><div><b>1 · Point at the footage</b><span>Pick a bucket and tick the folders that make up the delivery.</span></div><div><b>2 · Let it score</b><span>Every video is described, look-alikes are grouped into scenes, and the set gets the buyer&apos;s score.</span></div><div><b>3 · Choose what to send</b><span>The report says what to drop to reach a target score; tick, download the CSV, submit.</span></div></div>
      {U && <Link href="/usage" className="card" style={{ display: 'block' }}><span className="eyebrow">Distinct hours processed</span><div className="big">{num(Math.round(U.distinct_hours))}<small> hours{U.allowance_hours ? ` of ${num(U.allowance_hours)} approved` : ''}</small></div>
        {U.allowance_hours && <div className="progress"><i style={{ width: `${Math.min(100, (100 * U.distinct_hours) / U.allowance_hours)}%` }} /></div>}
        <p className="hint">{num(U.episodes)} distinct episodes in {U.deliveries.length} deliveries. A submission made of footage already processed adds nothing here. <span className="link">By delivery and by day ›</span></p></Link>}
      <HostCard />
      {!subs ? <p className="muted">Loading…</p> : <div className="grid">{subs.submissions.map((x: any) => {
        const u = U?.submissions?.[x.slug];
        return <Link key={x.slug} href={`/s/${x.slug}/`} className="card" style={{ margin: 0 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}><h3>{x.name}</h3>{x.score != null && <b>{sc40(x.score)}<span className="muted"> / 40</span></b>}</div>
          <p className="hint">{x.episodes ? `${num(x.episodes)} episodes · ${fmtH(x.hours)} · ${num(x.operators)} operators · ${plural(x.updates, 'update')}` : 'Scoring not finished'}</p>
          {u && <p className="hint">{u.new_hours > 0.5 ? <b>{fmtH(u.new_hours)} new</b> : <b>No new hours</b>}{u.seen_before_hours > 0.5 ? ` · ${fmtH(u.seen_before_hours)} processed before` : ''}</p>}
          <p className="hint">{x.sources.flatMap((s: any) => s.prefixes.map((p: string) => `${s.bucket}/${p}`)).join(', ')}</p>
          <p className="hint">{x.state === 'queued' ? 'Queued behind the run in progress' : x.state === 'running' ? `${x.stage} · ${Math.round(x.pct)}%` : x.state === 'failed' ? <span className="err">Last update failed</span> : x.pending?.new ? <span className="under">{num(x.pending.new)} new episodes in the folders</span> : x.last_update ? `Updated ${String(x.last_update).slice(0, 10)}` : 'No report yet'}</p>
        </Link>; })}</div>}
      <div className="card"><span className="eyebrow">New submission</span>
        <p className="hint">Name it, point at a bucket, tick the folders to score as one set. Folders already used elsewhere can be attached again; their episodes count as processed before.</p>
        <div className="row"><label className="f">Name<input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Submission 29 Nov" /></label>
          <label className="f">Bucket<input value={bucket} maxLength={63} onChange={(e) => setBucket(e.target.value)} placeholder="e.g. awign-ots" /></label>
          <button className="btn" onClick={list} disabled={!/^[A-Za-z0-9._-]{3,63}$/.test(bucket.trim())}>List folders</button></div>
        {folders && <div style={{ marginTop: 10 }}>{folders.map((f) => { const key = `${bucket.trim()}/${f.prefix}`; return <label key={f.prefix} className="row" style={{ margin: '4px 0' }}><input type="checkbox" checked={picked.has(f.prefix)} onChange={(e) => { const s = new Set(picked); e.target.checked ? s.add(f.prefix) : s.delete(f.prefix); setPicked(s); }} /><span className="sid">{f.prefix}</span><span className="muted">{num(f.videos)} videos · about {num(f.hours_est)} h{used[key] ? ` · already in ${used[key].join(', ')}` : ''}</span></label>; })}
          <button className="btn primary" disabled={!picked.size || !name.trim() || busy} onClick={create}>{busy ? 'Creating…' : `Create and score ${picked.size ? plural(picked.size, 'folder') : ''}`}</button></div>}
        {msg && <p className="hint err">{msg}</p>}
      </div>
    </div>
  );
}
