// The scoring worker: runs queued pipeline runs one at a time while the host is on, and keeps the host's state
// machine ticking (boot, idle stop). In production this process runs on the GPU box.
import { closePool, one } from '../lib/db';
import { hostIsOn, tickHost } from '../lib/host';
import { processRun } from '../lib/pipeline/run';

let stop = false;
process.on('SIGINT', () => { stop = true; });
process.on('SIGTERM', () => { stop = true; });

async function loop() {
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
