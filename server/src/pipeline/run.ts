// Runs the pipeline for a submission: list folders, diff against what is scored, process new video, re-group,
// publish a new version. Called by the worker (scripts/worker.ts), one run at a time. The adapter (mock or real)
// does the listing and the per-video work; everything from the diff onwards is the same for both.
import type { PoolClient } from 'pg';
import { one, q, tx } from '../db';
import { groupAll, type PairModel, type PipeEpisode } from '../scoring/cluster';
import { buyerScore } from '../scoring/core';
import type { BuyerConfig } from '../scoring/types';
import { cfgFor } from '../model';
import { getAdapter } from './adapter';
import { mockAdapter } from './mock';
import { pairModel } from './pairs';
import { STAGE, STAGES, type PipelineEpisode, type Source, type VideoRef } from './types';

export { STAGES };

export async function pendingFor(slug: string) {
  const sub = await one<{ sources: Source[] }>('select sources from submissions where slug = $1', [slug]);
  if (!sub) throw new Error('No such submission');
  const want = await (await getAdapter()).listVideos(sub.sources);
  const have = new Set((await q<{ id: string }>('select id from episodes where slug = $1', [slug])).map((r) => r.id));
  const wantIds = new Set(want.map((e) => e.id));
  const nw = want.filter((e) => !have.has(e.id));
  const rescore = (await one<{ n: string }>('select count(*) n from rescore_queue where slug = $1', [slug]))!.n;
  const pending = {
    checked_at: new Date().toISOString(), new: nw.length, deleted: [...have].filter((id) => !wantIds.has(id)).length, changed: 0, rescore: +rescore,
    hours_est: Math.round(nw.reduce((a, e) => a + (e.dur_est || 0), 0) / 3600), current: want.length, leads: new Set(want.map((e) => e.lead)).size,
    prefixes: sub.sources.flatMap((s) => s.prefixes.map((p) => `${s.bucket}/${p}`)),
  };
  await q('update submissions set pending = $2 where slug = $1', [slug, pending]);
  return pending;
}

async function setStage(runId: number, i: number, message: string, pct?: number) {
  await q('update runs set stage = $2, pct = greatest(coalesce(pct, 0), $3), message = $4 where id = $1', [runId, STAGES[i][0], pct ?? STAGES[i][1], message]);
}

// delayMs: how long the mock lingers on each stage (so the progress bar is visible); ignored by the real pipeline
export async function processRun(runId: number, delayMs?: number) {
  const run = (await one<{ slug: string; started_by: string }>('select * from runs where id = $1', [runId]))!;
  const slug = run.slug;
  await q("update runs set state = 'running', started_at = now(), stage = $2, pct = 2 where id = $1", [runId, STAGES[0][0]]);
  try {
    const adapter = await getAdapter();
    if (adapter === mockAdapter) mockAdapter.delayMs = delayMs;
    const sub = (await one<{ sources: Source[]; config: BuyerConfig; version: number; name: string }>('select * from submissions where slug = $1', [slug]))!;
    const want = await adapter.listVideos(sub.sources);
    const haveRows = await q<{ id: string; lead: string }>('select id, lead from episodes where slug = $1', [slug]);
    const have = new Set(haveRows.map((r) => r.id)), wantIds = new Set(want.map((e) => e.id));
    const added = want.filter((e) => !have.has(e.id)), gone = haveRows.filter((r) => !wantIds.has(r.id));
    const rescore = (await q<{ lead: string }>('select lead from rescore_queue where slug = $1', [slug])).map((r) => r.lead);
    // leads queued for a re-score are read again; their episodes keep the version they first arrived in
    const rescoreSet = new Set(rescore), redo: VideoRef[] = want.filter((e) => have.has(e.id) && rescoreSet.has(e.lead));
    const counts: Record<string, number> = { new: added.length, deleted: gone.length, changed: 0, rescore: rescore.length, hours_new_est: Math.round(added.reduce((a, e) => a + (e.dur_est || 0), 0) / 3600), current: want.length };
    await q('update runs set counts = $2 where id = $1', [runId, counts]);

    const { episodes, failed } = await adapter.process([...added, ...redo], { stage: (i, message, pct) => setStage(runId, i, message, pct) }, { force: new Set(redo.map((r) => r.id)) });
    const redoIds = new Set(redo.map((r) => r.id));
    const fresh = episodes.filter((e) => !redoIds.has(e.id)), reread = episodes.filter((e) => redoIds.has(e.id));
    if (failed.length) { counts.failed = failed.length; await q('update runs set counts = $2 where id = $1', [runId, counts]); }

    await setStage(runId, STAGE.group, 'Grouping scenes');
    const model = await pairModel();
    const version = sub.version + 1;
    await tx(async (c) => {
      for (const g of gone) await c.query("insert into lead_changes (slug, lead, old, new, kind, version) values ($1,$2,$3,'[]','removed',$4)", [slug, g.lead, JSON.stringify([g.id]), version]);
      if (gone.length) await c.query('delete from episodes where slug = $1 and id = any($2)', [slug, gone.map((g) => g.id)]);
      await insertEpisodes(c, slug, [...fresh, ...reread], version);
      for (const l of rescore) await c.query("insert into lead_changes (slug, lead, old, new, kind, version) values ($1,$2,'[]','[]','rescore',$3)", [slug, l, version]);
      await c.query('delete from rescore_queue where slug = $1', [slug]);
      await c.query('delete from pipeline_failures where slug = $1', [slug]);
      for (const f of failed) await c.query('insert into pipeline_failures (slug, id, video_key, error) values ($1,$2,$3,$4) on conflict (slug, id) do update set error = $4, tries = pipeline_failures.tries + 1, at = now()', [slug, f.ref.id, f.ref.key, f.error]);
      await regroup(c, slug, model);
      await c.query('update runs set stage = $2, pct = $3, message = $4 where id = $1', [runId, STAGES[STAGE.build][0], STAGES[STAGE.build][1], 'Writing the new version']);
      await detectCarried(c, slug, sub.name);
      const st = await c.query<{ n: string; h: number }>('select count(*) n, sum(dur)/3600 h from episodes where slug = $1', [slug]);
      const score = await buyerScoreOf(c, slug, await cfgFor(sub.config));
      const hoursNew = fresh.reduce((a, e) => a + e.dur, 0) / 3600;
      const note = `update by ${run.started_by}: ${fresh.length} episodes added, ${gone.length} removed${rescore.length ? `, ${rescore.length} re-read` : ''}${failed.length ? `, ${failed.length} could not be read` : ''}`;
      await c.query('insert into versions (slug, number, note, episodes, hours, hours_processed, added, gone, changed, kept, score) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
        [slug, version, version === 1 ? `first run by ${run.started_by}: all attached folders scored${failed.length ? `, ${failed.length} could not be read` : ''}` : note, +st.rows[0].n, st.rows[0].h ?? 0, hoursNew, fresh.length, gone.length, rescore.length, +st.rows[0].n - fresh.length, score]);
      await c.query('update submissions set version = $2, built_at = now(), pending = null where slug = $1', [slug, version]);
    });
    await q("update runs set state = 'done', stage = 'Published', pct = 100, finished_at = now(), message = $2 where id = $1", [runId, `version ${version} published${failed.length ? `; ${failed.length} ${failed.length === 1 ? 'video' : 'videos'} could not be read and will be tried again on the next update` : ''}`]);
  } catch (e) {
    await q("update runs set state = 'failed', finished_at = now(), message = $2 where id = $1", [runId, (e as Error).message]);
    throw e;
  }
}

// new episodes are inserted; ones read again (a re-score) are updated in place and keep idx and added_version
async function insertEpisodes(c: PoolClient, slug: string, eps: PipelineEpisode[], version: number) {
  const B = 500;
  for (let i = 0; i < eps.length; i += B) {
    const chunk = eps.slice(i, i + B);
    await c.query(
      `insert into episodes (slug, id, idx, lead, uuid, dur, l1, l2, l3, skill, job, diff, fdiff, fmoment, op, task, descr, biz, city, quality, card, things, rep, source, video_key, added_version)
       select $1, x.id, 0, x.lead, x.uuid, x.dur, x.l1, x.l2, x.l3, x.skill, x.job, x.diff, x.fdiff, x.fmoment, x.op, x.task, x.descr, x.biz, x.city, x.quality, x.card,
              array(select jsonb_array_elements_text(x.things)::int), x.rep, x.source, x.video_key, $3
       from jsonb_to_recordset($2::jsonb) as x(id text, lead text, uuid text, dur real, l1 text, l2 text, l3 text, skill text, job text, diff text, fdiff text, fmoment text,
            op text, task text, descr text, biz text, city text, quality jsonb, card jsonb, things jsonb, rep boolean, source text, video_key text)
       on conflict (slug, id) do update set dur = excluded.dur, l1 = excluded.l1, l2 = excluded.l2, l3 = excluded.l3, skill = excluded.skill, job = excluded.job,
            diff = excluded.diff, fdiff = excluded.fdiff, fmoment = excluded.fmoment, op = excluded.op, task = excluded.task, descr = excluded.descr, biz = excluded.biz,
            city = excluded.city, quality = excluded.quality, card = excluded.card, things = excluded.things, rep = excluded.rep, source = excluded.source, video_key = excluded.video_key`,
      [slug, JSON.stringify(chunk), version],
    );
  }
}

// group every episode of the submission under all six rules (all six things counted) and store scenes + stats
export async function regroup(c: PoolClient, slug: string, model?: PairModel) {
  const rows = (await c.query<{ id: string; dur: number; l2: string; things: number[] }>('select id, dur, l2, things from episodes where slug = $1 order by lead, uuid', [slug])).rows;
  for (let i = 0; i < rows.length; i += 2000) {
    const ids = rows.slice(i, i + 2000).map((r) => r.id);
    await c.query('update episodes e set idx = x.i - 1 + $3 from unnest($2::text[]) with ordinality as x(id, i) where e.slug = $1 and e.id = x.id', [slug, ids, i]);
  }
  const pe: PipeEpisode[] = rows.map((r) => ({ id: r.id, dur: r.dur, block: r.l2 || '', things: r.things }));
  const all = groupAll(pe, 63, model ?? (await pairModel()));
  await c.query('delete from scenes where slug = $1', [slug]);
  await c.query('delete from rule_stats where slug = $1', [slug]);
  for (const r of all) {
    await c.query('insert into scenes (slug, episode_id, k, scene, rank, pr) select $1, x.id, $2, x.s, x.r, x.p from unnest($3::text[], $4::int[], $5::int[], $6::text[]) as x(id, s, r, p)',
      [slug, r.k, pe.map((e) => e.id), r.scene, r.rank, r.pr]);
    await c.query('insert into rule_stats (slug, k, stats) values ($1,$2,$3)', [slug, r.k, r.stats]);
  }
}

// the same file already scored in another submission => evaluated before
async function detectCarried(c: PoolClient, slug: string, _name: string) {
  await c.query(
    `insert into carried (slug, lead, via, old, from_name, hours_before, sim, confirmed)
     select $1, e.lead, 'file', jsonb_agg(distinct o.id), min(s.name), sum(o.dur)/3600, null, true
     from episodes e join episodes o on o.uuid = e.uuid and o.slug <> e.slug join submissions s on s.slug = o.slug
     where e.slug = $1 group by e.lead
     on conflict (slug, lead) do nothing`, [slug]);
}

async function buyerScoreOf(c: PoolClient, slug: string, cfg: BuyerConfig) {
  const r = await c.query<{ kept: number; total: number }>(
    `select (select sum(m) from (select max(e.dur) m from episodes e join scenes s on s.slug = e.slug and s.episode_id = e.id and s.k = $2 where e.slug = $1 group by s.scene) t) kept,
            (select sum(dur) from episodes where slug = $1) total`, [slug, cfg.rule]);
  const { kept, total } = r.rows[0];
  return total ? +buyerScore(cfg, kept / total).toFixed(2) : null;
}
