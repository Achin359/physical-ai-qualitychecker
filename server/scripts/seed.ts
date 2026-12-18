// Resets the app tables and seeds the demo: four users, mock bucket folders, and two scored submissions (the second
// overlaps the first, so "evaluated before" and "processed before" have something to show). Safe to re-run.
import { closePool, q } from '../src/db';
import { seedDemoData, seedDemoUsers } from '../src/demo';

async function main() {
  await q('truncate settings, thing_vocab, pipeline_failures, users, submissions, runs, events, mock_folders, lead_changes, rescore_queue, carried, lead_decisions, submission_leads restart identity cascade');
  // back to the model versions the migration ships: Formant v2 in use, Ours v1 only, the assumed style score
  await q("delete from model_versions where family = 'ours' and name <> 'Ours v1'");
  await q("insert into settings (key, value, updated_by) select 'active_model', to_jsonb(id), 'seed' from model_versions where name = 'Formant v2'");
  await q(`insert into settings (key, value, updated_by) values ('style', '{"ref": 27.1}', 'seed')`);
  await q("update host set state = 'on', started_at = now(), started_by = 'seed', last_busy = now(), stop_reason = null where id = 1");
  await seedDemoUsers();
  if (process.env.PIPELINE === 'real') {
    // the demo submissions are mock data; with the real pipeline on, create submissions from your own bucket instead
    console.log('seeded users only (PIPELINE=real): log in as admin@example.com / admin123 and create a submission from a bucket folder');
  } else {
    await seedDemoData((slug) => console.log('scored', slug));
    console.log('seeded: log in as admin@example.com / admin123');
  }
  await closePool();
}
main().catch((e) => { console.error(e); process.exit(1); });
