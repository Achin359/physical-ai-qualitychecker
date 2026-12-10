// Re-groups scenes and re-ranks the /10 batches for every submission (or one) without a pipeline run. Use after a
// change to the grouping or ranking code, or to the pair-model settings:  npm run regroup -- [slug]
import { closePool, q, tx } from '../lib/db';
import { regroup } from '../lib/pipeline/run';

async function main() {
  const only = process.argv[2];
  for (const s of await q<{ slug: string; version: number }>('select slug, version from submissions where version > 0 order by slug')) {
    if (only && s.slug !== only) continue;
    await tx((c) => regroup(c, s.slug));
    console.log('regrouped', s.slug);
  }
  await closePool();
}
main().catch((e) => { console.error(e); process.exit(1); });
