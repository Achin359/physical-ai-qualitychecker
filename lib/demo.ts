// Demo content: four users with well-known passwords (local use only) and two scored submissions of mock data.
import { hashPassword } from './auth';
import { DEFAULT_BUYER_CONFIG } from './config';
import { q } from './db';
import { processRun } from './pipeline/run';

export async function seedDemoUsers() {
  for (const [email, name, role, pw] of [
    ['admin@example.com', 'Admin', 'admin', 'admin123'],
    ['ops@example.com', 'Ops', 'ops', 'ops123'],
    ['planner@example.com', 'Planner', 'planner', 'planner123'],
    ['viewer@example.com', 'Viewer', 'viewer', 'viewer123'],
  ]) await q('insert into users (email, name, role, password_hash) values ($1,$2,$3,$4) on conflict (email) do nothing', [email, name, role, await hashPassword(pw)]);
}

// mock bucket folders + two submissions scored by the mock pipeline + one recorded submission
export async function seedDemoData(onScored?: (slug: string) => void, size = Number(process.env.SEED_EPISODES || 2400)) {
  const folders = [
    ['awign-ots', 'batch-oct-21', Math.round(size * 0.55)],
    ['awign-ots', 'batch-oct-28', Math.round(size * 0.45)],
    ['awign-ots', 'batch-nov-10', Math.round(size * 0.3)],
    ['awign-pilot', 'pilot', 300],
  ] as const;
  for (const [b, p, n] of folders) await q('insert into mock_folders (bucket, prefix, videos) values ($1,$2,$3) on conflict (bucket, prefix) do nothing', [b, p, n]);
  const subs = [
    { slug: 'october-batches', name: 'October batches', sources: [{ bucket: 'awign-ots', prefixes: ['batch-oct-21', 'batch-oct-28'] }] },
    { slug: 'lead-pool', name: 'Lead pool (all folders)', sources: [{ bucket: 'awign-ots', prefixes: ['batch-oct-21', 'batch-oct-28', 'batch-nov-10'] }] },
  ];
  for (const s of subs) {
    await q('insert into submissions (slug, name, created_by, sources, config) values ($1,$2,$3,$4,$5)', [s.slug, s.name, 'seed', JSON.stringify(s.sources), DEFAULT_BUYER_CONFIG]);
    const r = await q<{ id: number }>("insert into runs (slug, kind, state, started_by) values ($1, 'update', 'queued', 'seed') returning id", [s.slug]);
    await processRun(r[0].id, 0);
    onScored?.(s.slug);
  }
  // a recorded submission, so the pool and on-hold states have data
  const leads = await q<{ lead: string }>("select distinct lead from episodes where slug = 'lead-pool' and source = 'awign-ots/batch-oct-21' order by lead limit 250");
  const { recordSubmission } = await import('./ledger');
  await recordSubmission('lead-pool', leads.map((l) => l.lead), 'Submission 21 Oct', 'seed');
}
