// The real pipeline adapter (PIPELINE=real). For each new video:
//   1. open it from the bucket with ffmpeg: length, evenly spaced stills, quality statistics
//   2. ask the vision model for the scene card (the six things), a difficulty grade and, if Awign's labels were not
//      supplied as metadata, the category labels
//   3. save that raw reading at once (table episode_raw), so a stopped run never pays for the same video twice
// Then, for the whole batch: embed the things' labels and turn them into category ids through the vocabulary.
import { q } from '../../db';
import { baseConfig as currentBuyerConfig } from '../../model';
import { STAGE, STAGES, type Failure, type FolderInfo, type PipelineAdapter, type PipelineEpisode, type VideoRef } from '../types';
import { embed, embedConfigured } from './embed';
import type { LabelOptions } from './prompt';
import { createStorage, refsFromList, toVideoRefs, type Storage } from './storage';
import { probe, quality, stills, type Probe, type QualityStats } from './video';
import { describe, visionConfigured, type VisionOut } from './vision';
import { canon } from './vocab';
import { loadVocab, saveVocab } from './vocab-db';

// Awign's own labels for an episode, read from metadata.json next to the video or in the lead's folder
export type Meta = Partial<Record<'l1' | 'l2' | 'l3' | 'skill' | 'job' | 'diff' | 'op' | 'task' | 'biz' | 'city', string>>;
const ALIASES: Record<keyof Meta, string[]> = {
  l1: ['l1', 'environment_l1', 'environment', 'env'], l2: ['l2', 'environment_l2', 'location'], l3: ['l3', 'environment_l3', 'scene'],
  skill: ['skill', 'skill_group'], job: ['job', 'job_family'], diff: ['difficulty', 'diff', 'difficulty_level'],
  op: ['operator_id', 'operator', 'op'], task: ['task_id', 'task'], biz: ['business', 'business_name', 'biz'], city: ['city', 'district'],
};
export function normMeta(raw: unknown): Meta {
  if (!raw || typeof raw !== 'object') return {};
  const lower = new Map(Object.entries(raw as Record<string, unknown>).map(([k, v]) => [k.toLowerCase(), v]));
  const out: Meta = {};
  for (const [k, names] of Object.entries(ALIASES) as [keyof Meta, string[]][])
    for (const n of names) { const v = lower.get(n); if (v != null && String(v).trim()) { out[k] = String(v).trim(); break; } }
  return out;
}

export type Raw = { probe: Probe; quality: QualityStats; vision: VisionOut; meta: Meta; size: number };

const THINGS = (v: VisionOut) => [canon(v.workspace), canon(v.layout), canon(v.objects), canon(v.tools), canon(v.materials), canon(v.workflow)];

// run `fn` over items with at most `limit` in flight
async function pool<T>(items: T[], limit: number, fn: (item: T, i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => { for (;;) { const i = next++; if (i >= items.length) return; await fn(items[i], i); } }));
}

export function assemble(ref: VideoRef, raw: Raw, things: number[]): PipelineEpisode {
  const v = raw.vision, m = raw.meta, pick = (a?: string, b?: string) => (a && a.trim() ? a.trim() : b && b.trim() ? b.trim() : 'unknown');
  const { static_share, ...qual } = raw.quality;
  return {
    id: ref.id, lead: ref.lead, uuid: ref.uuid, dur: Math.round(raw.probe.dur),
    l1: pick(m.l1, v.environment_l1), l2: pick(m.l2, v.location_l2), l3: pick(m.l3, v.scene_l3), skill: pick(m.skill, v.skill), job: pick(m.job, v.job),
    diff: pick(m.diff), fdiff: v.difficulty === 'unknown' ? null : v.difficulty, fmoment: v.difficulty === 'Hard' ? v.hard_moment : null,
    op: m.op || '', task: m.task || '', descr: v.description || '', biz: m.biz || '', city: m.city || '',
    quality: qual,
    card: { work_kind: v.work_kind, workspace: v.workspace, layout: v.layout, objects: v.objects, tools: v.tools, materials: v.materials, workflow: v.workflow },
    things, rep: v.repetitive || static_share >= Number(process.env.STATIC_SHARE_REP || 0.7),
    source: `${ref.bucket}/${ref.prefix}`, video_key: ref.key,
  };
}

export function createRealAdapter(deps: { storage?: Storage } = {}): PipelineAdapter {
  let storageP: Promise<Storage> | null = deps.storage ? Promise.resolve(deps.storage) : null;
  const storage = () => (storageP ||= createStorage());
  const sidecars = new Map<string, Set<string>>(); // per bucket: metadata.json keys seen while listing

  async function listFolder(bucket: string, prefix: string) {
    const objs = await (await storage()).listObjects(bucket, prefix);
    const set = sidecars.get(bucket) || new Set<string>(); sidecars.set(bucket, set);
    for (const o of objs) if (o.key.endsWith('/metadata.json')) set.add(o.key);
    return toVideoRefs(bucket, prefix, objs);
  }

  async function readMeta(ref: VideoRef): Promise<Meta> {
    const st = await storage(), known = sidecars.get(ref.bucket);
    const dir = ref.key.slice(0, ref.key.lastIndexOf('/')), leadDir = dir.slice(0, dir.lastIndexOf('/'));
    let out: Meta = {};
    for (const key of [`${leadDir}/metadata.json`, `${dir}/metadata.json`]) { // the episode's own file wins over the lead's
      if (known && !known.has(key)) continue;
      const t = await st.readText(ref.bucket, key);
      if (t) { try { out = { ...out, ...normMeta(JSON.parse(t)) }; } catch { /* unreadable metadata is ignored */ } }
    }
    return out;
  }

  return {
    name: 'real',
    async listFolders(bucket) {
      const st = await storage(), out: FolderInfo[] = [];
      for (const prefix of await st.listFolders(bucket)) {
        const refs = await listFolder(bucket, prefix);
        if (refs.length) out.push({ prefix, videos: refs.length, layout: 'leads', hours_est: Math.round(refs.reduce((a, r) => a + (r.dur_est || 0), 0) / 3600) });
      }
      return out;
    },
    async folderExists(bucket, prefix) { return (await listFolder(bucket, prefix)).length > 0; },
    async listVideos(sources) {
      const out: VideoRef[] = [], seen = new Set<string>();
      const add = (r: VideoRef) => { if (!seen.has(r.id)) { seen.add(r.id); out.push(r); } };
      for (const s of sources) {
        if (s.videos?.length) refsFromList(s.bucket, s.videos).forEach(add);
        for (const prefix of s.prefixes) (await listFolder(s.bucket, prefix)).forEach(add);
      }
      return out;
    },

    async process(refs, progress, opts = {}) {
      if (!refs.length) return { episodes: [], failed: [] };
      if (!visionConfigured()) throw new Error('The real pipeline needs a vision model: set VISION_BASE_URL and VISION_MODEL.');
      if (!embedConfigured()) throw new Error('The real pipeline needs an embedding model: set EMBED_BASE_URL and EMBED_MODEL.');
      const st = await storage(), force = opts.force || new Set<string>();
      const conc = Number(process.env.PIPELINE_CONCURRENCY || 8);
      await progress.stage(STAGE.workers, `${refs.length} videos to read, ${conc} at a time`);

      // saved readings from an earlier run (same object, same size)
      const raws = new Map<string, Raw>();
      for (let i = 0; i < refs.length; i += 1000) {
        const chunk = refs.slice(i, i + 1000);
        const rows = await q<{ bucket: string; key: string; size: string; data: Raw }>('select bucket, key, size, data from episode_raw where (bucket, key) in (select * from unnest($1::text[], $2::text[]))', [chunk.map((r) => r.bucket), chunk.map((r) => r.key)]);
        const by = new Map(rows.map((r) => [`${r.bucket}/${r.key}`, r]));
        for (const r of chunk) { const hit = by.get(`${r.bucket}/${r.key}`); if (hit && !force.has(r.id) && Number(hit.size) === (r.size || 0)) raws.set(r.id, hit.data); }
      }

      const cfg = currentBuyerConfig();
      const labels: LabelOptions = { l1: Object.keys(cfg.targets.l1 || {}), l2: Object.keys(cfg.targets.l2 || {}), skill: Object.keys(cfg.targets.skill || {}), job: Object.keys(cfg.targets.job || {}) };
      const failed: Failure[] = [], todo = refs.filter((r) => !raws.has(r.id));
      const span = STAGES[STAGE.fingerprints][1] - STAGES[STAGE.keyframes][1];
      let done = 0, lastTick = 0;
      const tick = async (forceTick = false) => {
        if (!forceTick && Date.now() - lastTick < 3000) return; lastTick = Date.now();
        await progress.stage(STAGE.keyframes, `${done} of ${todo.length} videos read and described${failed.length ? `, ${failed.length} could not be read` : ''}`, STAGES[STAGE.keyframes][1] + (todo.length ? (span * done) / todo.length : span));
      };
      await tick(true);
      await pool(todo, conc, async (ref) => {
        try {
          const input = await st.input(ref.bucket, ref.key);
          const p = await probe(input), s = await stills(input, p), meta = await readMeta(ref);
          const haveLabels = !!(meta.l1 && meta.l2 && meta.skill && meta.job);
          const vision = await describe(s.jpegs, p.dur, haveLabels ? null : labels);
          const raw: Raw = { probe: p, quality: quality(s.grays, p), vision, meta, size: ref.size || 0 };
          await q('insert into episode_raw (bucket, key, size, data) values ($1,$2,$3,$4) on conflict (bucket, key) do update set size = $3, data = $4, at = now()', [ref.bucket, ref.key, raw.size, raw]);
          raws.set(ref.id, raw);
        } catch (e) { const error = (e as Error).message.slice(0, 400); failed.push({ ref, error }); console.warn(`pipeline: could not read ${ref.id}: ${error}`); }
        done++; await tick();
      });
      await tick(true);

      // the vocabulary: embed every label not seen before, then hand out ids in a fixed order so reruns agree
      await progress.stage(STAGE.fingerprints, 'Matching what was seen against earlier scenes');
      const vocab = await loadVocab();
      const ok = refs.filter((r) => raws.has(r.id)).sort((a, b) => (a.id < b.id ? -1 : 1));
      const labelsToEmbed = new Map<string, null | Float32Array>();
      for (const r of ok) for (const t of THINGS(raws.get(r.id)!.vision)) if (t) labelsToEmbed.set(t, null);
      const texts = [...labelsToEmbed.keys()];
      const vecs = await embed(texts);
      texts.forEach((t, i) => labelsToEmbed.set(t, vecs[i]));
      await progress.stage(STAGE.label, `${ok.length} episodes labelled`);
      const episodes = ok.map((r) => {
        const raw = raws.get(r.id)!;
        return assemble(r, raw, THINGS(raw.vision).map((t, param) => vocab.assign(param, t, t ? labelsToEmbed.get(t)! : null)));
      });
      await saveVocab(vocab);
      return { episodes, failed };
    },
  };
}
