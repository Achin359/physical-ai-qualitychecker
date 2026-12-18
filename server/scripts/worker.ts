// The scoring worker: runs queued pipeline runs one at a time while the host is on, and keeps the host's state
// machine ticking (boot, idle stop). In production this process runs on the GPU box.
import { closePool, one } from '../src/db';
import { hostIsOn, tickHost } from '../src/host';
import { processRun } from '../src/pipeline/run';

let stop = false;
process.on('SIGINT', () => { stop = true; });
process.on('SIGTERM', () => { stop = true; });

async function loop() {
  // one worker: a run still marked running was cut off by a restart; queue it again (finished videos are reused)
  const cut = await one<{ n: number }>("with r as (update runs set state = 'queued', stage = null, pct = 0, message = 'restarted' where state = 'running' returning 1) select count(*)::int n from r");
  if (cut?.n) console.log(`worker: ${cut.n} interrupted run(s) queued again`);
  console.log('worker: waiting for runs');
  while (!stop) {
    try {
      await tickHost();
      if (await hostIsOn()) {
        const run = await one<{ id: number; slug: string }>("select id, slug from runs where state = 'queued' and kind = 'update' order by id limit 1");
        if (run) { console.log(`worker: run ${run.id} for ${run.slug}`); await processRun(run.id).catch((e) => console.error('run failed', e.message)); continue; }
      }
    } catch (e) { console.error('worker error', (e as Error).message); }
    await new Promise((r) => setTimeout(r, 1000));
  }
  await closePool();
}
loop();
