// Seeds users, mock bucket folders, and two scored submissions (the second overlaps the first, so "evaluated before"
// and "processed before" have something to show). Safe to re-run: it resets the app tables first.
import { DEFAULT_BUYER_CONFIG } from '../lib/config';
import { closePool, q } from '../lib/db';
import { hashPassword } from '../lib/auth';
import { processRun } from '../lib/pipeline/run';

const SIZE = Number(process.env.SEED_EPISODES || 2400); // episodes in the main submission

async function main() {
  await q('truncate settings, thing_vocab, pipeline_failures, users, submissions, runs, events, mock_folders, lead_changes, rescore_queue, carried, lead_decisions, submission_leads restart identity cascade');
  await q("update host set state = 'on', started_at = now(), started_by = 'seed', last_busy = now(), stop_reason = null where id = 1");
  for (const [email, name, role, pw] of [
    ['admin@example.com', 'Admin', 'admin', 'admin123'],
    ['ops@example.com', 'Ops', 'ops', 'ops123'],
    ['planner@example.com', 'Planner', 'planner', 'planner123'],
    ['viewer@example.com', 'Viewer', 'viewer', 'viewer123'],
  ]) await q('insert into users (email, name, role, password_hash) values ($1,$2,$3,$4)', [email, name, role, await hashPassword(pw)]);

  if (process.env.PIPELINE === 'real') {
    // the demo submissions are mock data; with the real pipeline on, create submissions from your own bucket instead
    console.log('seeded users only (PIPELINE=real): log in as admin@example.com / admin123 and create a submission from a bucket folder');
    await closePool();
    return;
  }

  const folders = [
    ['awign-ots', 'batch-oct-21', Math.round(SIZE * 0.55)],
    ['awign-ots', 'batch-oct-28', Math.round(SIZE * 0.45)],
    ['awign-ots', 'batch-nov-10', Math.round(SIZE * 0.3)],
    ['awign-pilot', 'pilot', 300],
  ] as const;
  for (const [b, p, n] of folders) await q('insert into mock_folders (bucket, prefix, videos) values ($1,$2,$3)', [b, p, n]);

  const subs = [
    { slug: 'october-batches', name: 'October batches', sources: [{ bucket: 'awign-ots', prefixes: ['batch-oct-21', 'batch-oct-28'] }] },
    { slug: 'lead-pool', name: 'Lead pool (all folders)', sources: [{ bucket: 'awign-ots', prefixes: ['batch-oct-21', 'batch-oct-28', 'batch-nov-10'] }] },
  ];
  for (const s of subs) {
    await q('insert into submissions (slug, name, created_by, sources, config) values ($1,$2,$3,$4,$5)', [s.slug, s.name, 'seed', JSON.stringify(s.sources), DEFAULT_BUYER_CONFIG]);
    const r = await q<{ id: number }>("insert into runs (slug, kind, state, started_by) values ($1, 'update', 'queued', 'seed') returning id", [s.slug]);
    await processRun(r[0].id, 0);
    console.log('scored', s.slug);
  }
  // a recorded submission, so the pool and on-hold states have data
  const leads = await q<{ lead: string }>("select distinct lead from episodes where slug = 'lead-pool' and source = 'awign-ots/batch-oct-21' order by lead limit 250");
  const { recordSubmission } = await import('../lib/ledger');
  await recordSubmission('lead-pool', leads.map((l) => l.lead), 'Submission 21 Oct', 'seed');
  console.log('seeded: log in as admin@example.com / admin123');
  await closePool();
}
main().catch((e) => { console.error(e); process.exit(1); });
