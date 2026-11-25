'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, fmtWhen, track } from '@/lib/client';
import { num, sc40 } from '@/lib/scoring/core';

export const STAGES: [string, number][] = [['Listing the folders', 2], ['Starting workers', 4], ['Extracting keyframes', 6], ['Embedding', 40], ['Gathering fingerprints', 60], ['Describing scenes', 62], ['Labelling from the footage', 70], ['Grouping scenes', 76], ['Building the report', 94], ['Published', 100]];

export function hostWords(h: any) {
  if (!h) return null;
  switch (h.state) {
    case 'off': return { dot: '', label: 'Off', text: `Reports stay readable. It boots in seconds when asked${h.stopped_at ? `; off since ${fmtWhen(h.stopped_at)}` : ''}.` };
    case 'starting': return { dot: 'busy', label: 'Starting', text: `Started by ${h.started_by || 'someone'} as ${h.type}. Queued work runs as soon as it is up.` };
    case 'on': return { dot: 'on', label: 'On', text: h.runs?.length ? `Running: ${h.runs.map((r: any) => `${r.slug} (${r.stage}, ${Math.round(r.pct)}%)`).join(', ')}.` : h.hold_until ? `Nothing running. Kept on until ${fmtWhen(h.hold_until)}.` : h.idle_stop_at ? `Nothing running. Turns itself off at ${fmtWhen(h.idle_stop_at)} unless something starts.` : 'Nothing running.' };
    case 'stopping': return { dot: 'busy', label: 'Shutting down', text: `${h.stop_reason || 'Finished its work'}.` };
    default: return { dot: 'warn', label: h.state, text: h.error || '' };
  }
}

// smoothed progress: never goes backwards; creeps 0.5 pt/min toward the next stage between updates (PRD 5.11)
function useLivePct(u: any) {
  const ref = useRef({ run: null as unknown, pct: 0, since: 0, shown: 0 });
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  if (!u || u.state !== 'running') return 0;
  const L = ref.current, pct = Math.max(0, Math.min(100, +u.pct || 0));
  if (L.run !== u.run_id) Object.assign(L, { run: u.run_id, pct, since: Date.now(), shown: pct });
  if (pct !== L.pct) Object.assign(L, { pct, since: Date.now() });
  const i = STAGES.findIndex(([k]) => (u.stage || '').startsWith(k)), next = i >= 0 && i + 1 < STAGES.length ? STAGES[i + 1][1] : 100;
  L.shown = Math.max(L.shown, pct + Math.min(Math.max(0, next - 1 - pct), ((Date.now() - L.since) / 60000) * 0.5));
  return L.shown;
}

export function UpdateCard({ slug, onPublished, poolScore }: { slug: string; onPublished?: () => void; poolScore?: number | null }) {
  const [u, setU] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const prev = useRef<string | null>(null);
  const poll = useCallback(async () => {
    try { const s = await api(`/api/subs/${slug}/status`); setU(s); if ((prev.current === 'running' || prev.current === 'queued') && s.state === 'done') onPublished?.(); prev.current = s.state; }
    catch (e) { setU({ state: 'unreachable', message: (e as Error).message }); }
  }, [slug, onPublished]);
  useEffect(() => {
    poll();
    const t = setInterval(poll, u && (u.state === 'running' || u.state === 'queued') ? 3000 : u?.host?.state === 'starting' || u?.host?.state === 'stopping' ? 3000 : 20000);
    return () => clearInterval(t);
  }, [poll, u?.state, u?.host?.state]);
  const pct = useLivePct(u);
  const act = async (fn: () => Promise<unknown>) => { setBusy(true); setMsg(''); try { await fn(); } catch (e) { setMsg(e instanceof ApiError ? e.message : 'Could not reach the server'); } setBusy(false); setConfirm(false); poll(); };

  if (!u) return <div className="card"><span className="eyebrow">Report updates</span><p className="muted">Checking the scoring host…</p></div>;
  const h = u.host, hw = hostWords(h), off = h && h.state !== 'on', p = u.pending || {};
  const hostLine = hw && <p className="hint"><i className={`dot ${hw.dot}`} />Scoring host {hw.label.toLowerCase()} · {hw.text}</p>;
  if (u.state === 'queued') return <div className="card"><span className="eyebrow">Report update queued</span>{hostLine}<p>Queued {fmtWhen(u.queued_at)} by {u.started_by}. The host runs one submission at a time; this one starts on its own.</p></div>;
  if (u.state === 'running') {
    const i = STAGES.findIndex(([k]) => (u.stage || '').startsWith(k)), c = u.counts || {};
    return <div className="card"><span className="eyebrow">Report update in progress</span>
      <div className="row" style={{ justifyContent: 'space-between' }}><p style={{ margin: '6px 0' }}><b>{u.stage}</b> · {u.message}</p><b style={{ fontSize: 22 }}>{Math.floor(pct)}%</b></div>
      <p className="hint">Started {fmtWhen(u.started_at)} by {u.started_by} · {num(c.new || 0)} new episodes{c.hours_new_est ? ` (about ${c.hours_new_est} h)` : ''}{c.deleted ? `, ${c.deleted} removed` : ''}{c.rescore ? `, ${c.rescore} rescored` : ''}. The report keeps showing the current version until this one is published.</p>
      <div className="progress"><i style={{ width: `${pct}%` }} /></div>
      <ol className="stages">{STAGES.slice(0, -1).map(([k], j) => <li key={k} className={j < i ? 'done' : j === i ? 'now' : ''}>{j < i ? '✓ ' : ''}{k}</li>)}</ol></div>;
  }
  const hasNew = !!(p.new || p.deleted || p.rescore);
  const last = u.state === 'done' ? `Last update ${fmtWhen(u.finished_at)} by ${u.started_by || 'someone'}: ${u.message || 'done'}${u.version?.score != null ? `, ${sc40(u.version.score)} / 40 for the whole submission${poolScore != null ? ` (the pool scores ${sc40(poolScore)})` : ''}` : ''}.` : u.state === 'failed' ? `The last update failed at "${u.stage}": ${u.message}` : 'No update has been run from here yet.';
  const pendingLine = p.checked_at ? (hasNew ? `${p.leads ? `${num(p.leads)} leads in the folders; ` : ''}${[p.new && `${num(p.new)} new episodes (about ${p.hours_est} h)`, p.deleted && `${p.deleted} removed`, p.rescore && `${p.rescore} queued for rescoring`].filter(Boolean).join(', ')}, as of ${fmtWhen(p.checked_at)}.` : `Nothing new as of ${fmtWhen(p.checked_at)}.`) : 'The folders have not been checked yet.';
  const startAndUpdate = () => act(async () => { await api('/api/host/start', { body: { slug } }); track('Report action', { Action: 'Host start for update', slug }); });
  const startHost = () => act(() => api('/api/host/start', { body: {} }));
  const check = () => act(() => api(`/api/subs/${slug}/update`, { body: { check: true } }));
  const update = () => act(async () => { await api(`/api/subs/${slug}/update`, { body: {} }); track('Report action', { Action: 'Report update clicked', slug }); });
  return (
    <div className="card"><span className="eyebrow">Report updates</span>{hostLine}
      {(p.prefixes || []).length > 0 && <p className="hint">Folders: {p.prefixes.map((f: string) => <span key={f} className="sid">{f} </span>)}</p>}
      <p style={{ margin: '6px 0' }}>{pendingLine}</p><p className="hint">{last}</p>
      <div className="row">
        {busy ? <button className="btn" disabled>Working…</button>
          : h?.state === 'stopping' ? <button className="btn" disabled>Host shutting down</button>
          : h?.state === 'starting' ? <button className="btn" disabled>Host starting…</button>
          : confirm ? <><span className="hint">{off ? 'The host is off. Yes starts it and runs the pipeline on the new video when it is up.' : 'Run the pipeline on the new video now? Progress shows here.'}</span><button className="btn primary sm" onClick={off ? startAndUpdate : update}>Yes, {off ? 'start the host and update' : 'update the report'}</button><button className="btn sm" onClick={() => setConfirm(false)}>Not now</button></>
          : hasNew ? <button className="btn primary" onClick={() => setConfirm(true)}>{off ? 'Start the host and update' : 'Update report'}</button>
          : off ? <button className="btn" onClick={startHost}>Start the host</button>
          : <button className="btn" onClick={check}>Check for new video</button>}
      </div>
      {msg && <p className="hint err">{msg}</p>}
    </div>
  );
}

export function HostCard() {
  const [h, setH] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api('/api/host').then((d) => setH(d.host)).catch(() => {}), []);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);
  if (!h) return null;
  const hw = hostWords(h)!, idle = h.state === 'on' && !h.runs?.length;
  const act = async (a: string, body = {}) => { setBusy(true); setMsg(''); try { const d = await api(`/api/host/${a}`, { body }); setH(d.host); } catch (e) { setMsg((e as Error).message); } setBusy(false); };
  return (
    <div className="card"><div className="row" style={{ justifyContent: 'space-between' }}>
      <div><span className="eyebrow">Scoring host</span><p style={{ margin: '6px 0' }}><i className={`dot ${hw.dot}`} /><b>{hw.label}</b> · {hw.text}</p>
        <p className="hint">{msg ? <span className="err">{msg}</span> : 'The host scores new video and publishes updates; it costs money only while it is on.'}</p></div>
      <div className="row">
        {busy ? <button className="btn" disabled>Working…</button>
          : h.state === 'off' ? <button className="btn primary" onClick={() => act('start')}>Start the host</button>
          : idle ? <><button className="btn sm" onClick={() => act('hold', { hours: 4 })}>Keep on 4 h</button><button className="btn sm" onClick={() => act('stop')}>Turn off now</button></> : null}
      </div></div></div>
  );
}
