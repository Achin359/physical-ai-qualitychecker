import { one, q } from './db';
import { hostInfo } from './host';

export async function statusOf(slug: string) {
  const sub = await one<{ name: string; version: number; pending: Record<string, unknown> | null }>('select name, version, pending from submissions where slug = $1', [slug]);
  if (!sub) return null;
  const run = await one<Record<string, unknown>>('select * from runs where slug = $1 order by id desc limit 1', [slug]);
  const v = await one<{ number: number; score: number; hours: number }>('select number, score, hours from versions where slug = $1 order by number desc limit 1', [slug]);
  const host = await hostInfo();
  // videos the last run could not read (real pipeline); they are tried again on the next update
  const failures = await q<{ id: string; error: string }>('select id, error from pipeline_failures where slug = $1 order by id limit 50', [slug]);
  return {
    state: run ? run.state : sub.version ? 'done' : 'idle',
    run_id: run?.id ?? null, stage: run?.stage ?? null, pct: run?.pct ?? 0, message: run?.message ?? null,
    started_by: run?.started_by ?? null, started_at: run?.started_at ?? null, finished_at: run?.finished_at ?? null, queued_at: run?.queued_at ?? null,
    counts: run?.counts ?? null, name: sub.name, version: v, pending: sub.pending, host, failures,
  };
}
