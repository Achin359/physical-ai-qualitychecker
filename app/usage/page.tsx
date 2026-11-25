'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { UsageChart } from '@/components/charts';
import { Head, Kpi, Table } from '@/components/ui';
import { api } from '@/lib/client';
import { num } from '@/lib/scoring/core';

export default function Usage() {
  const [U, setU] = useState<any>(null);
  useEffect(() => { api('/api/usage').then(setU).catch(() => setU({ error: true })); }, []);
  if (!U) return <div className="wrap"><p className="muted">Loading…</p></div>;
  if (U.error) return <div className="wrap"><p className="err">Not available right now.</p></div>;
  const subs = Object.entries(U.submissions).map(([slug, d]: any) => ({ slug, ...d })).sort((a: any, b: any) => b.new_hours - a.new_hours);
  return (
    <div className="wrap">
      <Head back={['/', 'All submissions']} title="Hours processed" sub={U.note} />
      <div className="grid">
        <Kpi title="Distinct hours processed" big={num(Math.round(U.distinct_hours))} small="hours"><p className="hint">{num(U.episodes)} distinct episodes across {U.deliveries.length} deliveries.</p></Kpi>
        {U.allowance_hours && <Kpi title="Approved hours" big={num(Math.max(0, Math.round(U.allowance_hours - U.distinct_hours)))} small="hours left"><div className="progress"><i style={{ width: `${Math.min(100, (100 * U.distinct_hours) / U.allowance_hours)}%` }} /></div></Kpi>}
      </div>
      <h2>Over time</h2><div className="card"><UsageChart days={U.daily} /></div>
      <h2>Submissions</h2>
      <Table rowKey={(r: any) => r.slug} rows={subs} cols={[
        { h: 'Submission', f: (d: any) => <Link className="link" href={`/s/${d.slug}/`}>{d.name}</Link> },
        { h: 'Episodes', num: true, f: (d: any) => num(d.episodes) },
        { h: 'Hours in it', num: true, f: (d: any) => num(Math.round(d.hours)) },
        { h: 'Processed before', num: true, f: (d: any) => num(Math.round(d.seen_before_hours)) },
        { h: 'New, counted', num: true, f: (d: any) => <b>{num(Math.round(d.new_hours))}</b> },
      ]} />
      <h2>By day</h2>
      <Table rowKey={(d: any) => d.date} rows={U.daily.slice().reverse()} cols={[{ h: 'Day', f: (d: any) => d.date }, { h: 'Hours processed', num: true, f: (d: any) => num(Math.round(d.hours)) }, { h: 'Running total', num: true, f: (d: any) => num(Math.round(d.cumulative)) }]} />
    </div>
  );
}
