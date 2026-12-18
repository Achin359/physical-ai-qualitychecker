// Builds what the browser needs for a submission. Unlike the original's 44 MB report.json, the episode list is slim
// (no long card fields, no descriptions) and long fields load per episode.
import { one, q } from './db';
import { pairModel } from './pipeline/pairs';
import { clusterRule, diffCount, probableRepeats, rankAndStats, type PipeEpisode } from './scoring/cluster';
import { pRepeat } from './scoring/core';
import type { BuyerConfig, RuleStats } from './scoring/types';

export type ReportPayload = Awaited<ReturnType<typeof buildReport>>;

export async function buildReport(slug: string) {
  const sub = await one<{ slug: string; name: string; version: number; built_at: string; config: BuyerConfig; sources: unknown; created_at: string }>('select * from submissions where slug = $1', [slug]);
  if (!sub) return null;
  if (!sub.version) return { slug, name: sub.name, version: 0, ready: false as const };
  const eps = await q<Record<string, unknown>>(
    `select idx, id, lead, uuid, dur, l1, l2, l3, skill, job, diff, fdiff, fmoment, op, task, quality, card->>'work_kind' wk, card->>'workspace' ws, rep
     from episodes where slug = $1 order by idx`, [slug]);
  const sc = await q<{ episode_id: string; k: number; scene: number; rank: number; pr: string | null }>('select episode_id, k, scene, rank, pr from scenes where slug = $1', [slug]);
  const pos = new Map(eps.map((e, i) => [e.id as string, i]));
  const scene: number[][] = Array.from({ length: 6 }, () => new Array(eps.length).fill(0));
  const rank: number[][] = Array.from({ length: 6 }, () => new Array(eps.length).fill(0));
  const pr: (string | null)[][] = Array.from({ length: 6 }, () => new Array(eps.length).fill(null));
  for (const s of sc) { const i = pos.get(s.episode_id)!; scene[s.k - 1][i] = s.scene; rank[s.k - 1][i] = s.rank; pr[s.k - 1][i] = s.pr; }
  const rules = Object.fromEntries((await q<{ k: number; stats: RuleStats }>('select k, stats from rule_stats where slug = $1', [slug])).map((r) => [r.k, r.stats]));
  const versions = await q('select number, snapshot, note, episodes, hours, hours_processed, added, gone, changed, kept, score from versions where slug = $1 order by number', [slug]);
  const ds = await one<Record<string, number>>('select count(*)::int episodes, sum(dur)/3600 hours, count(distinct op)::int operators, count(distinct biz)::int businesses, count(distinct lead)::int leads from episodes where slug = $1', [slug]);
  return {
    ready: true as const, slug, name: sub.name, version: sub.version, built_at: sub.built_at, config: sub.config, rules, versions, dataset: ds,
    episodes: eps.map((e, i) => ({
      idx: i, id: e.id, lead: e.lead, uuid: e.uuid, dur: e.dur, l1: e.l1, l2: e.l2, l3: e.l3, skill: e.skill, job: e.job, diff: e.diff, fdiff: e.fdiff, fmoment: e.fmoment,
      op: e.op, task: e.task, desc: '', q: e.quality, card: { work_kind: e.wk, workspace: e.ws }, rep: e.rep,
      scene: scene.map((a) => a[i]), rank: rank.map((a) => a[i]), pr: pr.map((a) => a[i]),
    })),
  };
}

async function pipeEpisodes(slug: string) {
  return (await q<{ id: string; dur: number; l2: string; things: number[] }>('select id, dur, l2, things from episodes where slug = $1 order by idx', [slug]))
    .map((r) => ({ id: r.id, dur: r.dur, block: r.l2 || '', things: r.things }) as PipeEpisode);
}

// a custom set of counted things: grouped on demand, cached per version (the original precomputed every combo file)
const COMBO = new Map<string, unknown>();
export async function comboFor(slug: string, mask: number, k: number) {
  const v = (await one<{ version: number }>('select version from submissions where slug = $1', [slug]))?.version;
  const key = `${slug}|${v}|${mask}|${k}`;
  if (COMBO.has(key)) return COMBO.get(key);
  const pe = await pipeEpisodes(slug);
  const scene = clusterRule(pe, k, mask), { rank, stats } = rankAndStats(pe, scene, k), pr = probableRepeats(pe, scene, k, mask, await pairModel());
  const out = { mask, k, scene, rank, pr, stats };
  COMBO.set(key, out);
  if (COMBO.size > 50) COMBO.delete(COMBO.keys().next().value!);
  return out;
}

// one episode in full, with its look-alikes: the closest episodes in the same location, with per-thing "same" odds
export async function episodeDetail(slug: string, id: string) {
  const e = await one<Record<string, unknown> & { l2: string; things: number[] }>('select * from episodes where slug = $1 and id = $2', [slug, id]);
  if (!e) return null;
  const others = await q<{ id: string; dur: number; things: number[] }>('select id, dur, things from episodes where slug = $1 and l2 = $2 and id <> $3', [slug, e.l2, id]);
  const me: PipeEpisode = { id, dur: e.dur as number, block: e.l2, things: e.things }, sameProb = await pairModel();
  const la = others
    .map((o) => ({ o, d: diffCount(me, { id: o.id, dur: o.dur, block: e.l2, things: o.things }) }))
    .sort((a, b) => a.d - b.d || (a.o.id < b.o.id ? -1 : 1)).slice(0, 8)
    .map(({ o }) => { const same = sameProb(me, { id: o.id, dur: o.dur, block: e.l2, things: o.things }); return { id: o.id, same, prk: [1, 2, 3, 4, 5, 6].map((k) => pRepeat(same.map((s) => 1 - s), k)) }; });
  const { things: _t, ...rest } = e;
  return { ...rest, la };
}

// closest other scenes: for each other scene in the same locations, its most likely repeat pair
export async function nearScenes(slug: string, sceneId: number, k: number) {
  const mine = await q<{ id: string; l2: string; things: number[]; dur: number }>('select e.id, e.l2, e.things, e.dur from episodes e join scenes s on s.slug = e.slug and s.episode_id = e.id and s.k = $3 where e.slug = $1 and s.scene = $2', [slug, sceneId, k]);
  if (!mine.length) return [];
  const blocks = [...new Set(mine.map((m) => m.l2))];
  const others = await q<{ id: string; l2: string; things: number[]; dur: number; scene: number }>('select e.id, e.l2, e.things, e.dur, s.scene from episodes e join scenes s on s.slug = e.slug and s.episode_id = e.id and s.k = $3 where e.slug = $1 and e.l2 = any($2) and s.scene <> $4', [slug, blocks, k, sceneId]);
  const best = new Map<number, [number, number[], string, string]>(), sameProb = await pairModel();
  for (const a of mine) for (const b of others) {
    if (a.l2 !== b.l2) continue;
    const same = sameProb({ id: a.id, dur: a.dur, block: a.l2, things: a.things }, { id: b.id, dur: b.dur, block: b.l2, things: b.things });
    const p = pRepeat(same.map((s) => 1 - s), k), cur = best.get(b.scene);
    if (!cur || p > cur[0]) best.set(b.scene, [p, same, a.id, b.id]);
  }
  return [...best.entries()].sort((x, y) => y[1][0] - x[1][0]).slice(0, 8).map(([scene, [p, same, here, there]]) => ({ scene, p: p < 0.05 ? null : p, same, here, there }));
}

export async function usage() {
  // each distinct file (uuid) counts once, on the day its first submission processed it
  const rows = await q<{ uuid: string; dur: number; slug: string; at: string }>(
    `select distinct on (e.uuid) e.uuid, e.dur, e.slug, v.created_at at from episodes e
     join versions v on v.slug = e.slug and v.number = e.added_version order by e.uuid, v.created_at`);
  const subs = await q<{ slug: string; name: string; created_at: string }>('select slug, name, created_at from submissions order by created_at');
  const daily = new Map<string, number>(), firstBy = new Map<string, number>();
  for (const r of rows) { const d = new Date(r.at).toISOString().slice(0, 10); daily.set(d, (daily.get(d) || 0) + r.dur / 3600); firstBy.set(r.slug, (firstBy.get(r.slug) || 0) + r.dur / 3600); }
  const totals = await q<{ slug: string; n: number; h: number }>('select slug, count(*)::int n, sum(dur)/3600 h from episodes group by slug');
  const T = new Map(totals.map((t) => [t.slug, t]));
  let cum = 0;
  const days = [...daily.entries()].sort().map(([date, hours]) => ({ date, hours, cumulative: (cum += hours) }));
  const submissions = Object.fromEntries(subs.map((s) => { const t = T.get(s.slug); const nh = firstBy.get(s.slug) || 0; return [s.slug, { name: s.name, episodes: t?.n || 0, hours: t?.h || 0, new_hours: nh, seen_before_hours: Math.max(0, (t?.h || 0) - nh) }]; }));
  return {
    updated: new Date().toISOString(), distinct_hours: cum, episodes: rows.length, allowance_hours: Number(process.env.ALLOWANCE_HOURS || 0) || null,
    deliveries: subs.map((s) => ({ name: s.name, first: new Date(s.created_at).toISOString().slice(0, 10), episodes: T.get(s.slug)?.n || 0, in_hours: T.get(s.slug)?.h || 0, hours: firstBy.get(s.slug) || 0, seen_before_hours: Math.max(0, (T.get(s.slug)?.h || 0) - (firstBy.get(s.slug) || 0)) })),
    daily: days, submissions, note: 'Every hour of footage is counted once, on the day it was first processed.',
  };
}
