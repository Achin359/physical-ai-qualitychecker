// Unit tests for the real pipeline's parts. No database and no network: storage is a stub or a temp folder, the
// models are the stand-in server, and the video tests make their own clips with ffmpeg (skipped if it is missing).
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clusterRule, diffCount, probableRepeatsAll, sameProb, type PipeEpisode } from '../lib/scoring/cluster';
import { assemble, normMeta, type Raw } from '../lib/pipeline/real';
import { embed, unit } from '../lib/pipeline/real/embed';
import { makeSampleBucket } from '../lib/pipeline/real/sample';
import { createFsStorage, createS3Storage, parseVideoKey, toVideoRefs } from '../lib/pipeline/real/storage';
import { startStubModels } from '../lib/pipeline/real/stub';
import { GRAY_H, GRAY_W, laplacianVar, leftEyeCrop, probe, quality, stills } from '../lib/pipeline/real/video';
import { describe as describeVideo, parseModelJson, VisionOut } from '../lib/pipeline/real/vision';
import { canon, Vocab, vocabPairModel } from '../lib/pipeline/real/vocab';

const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); execFileSync('ffprobe', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

describe('bucket layout', () => {
  it('reads lead and episode from a video key and ignores everything else', () => {
    expect(parseVideoKey('batch-1/lead_id_ab12/episode_uuid_9f-01/stereo.mp4')).toEqual({ lead: 'ab12', uuid: '9f-01' });
    expect(parseVideoKey('lead_id_ab12/episode_uuid_9f-01/stereo.mp4')).toEqual({ lead: 'ab12', uuid: '9f-01' });
    expect(parseVideoKey('batch-1/lead_id_ab12/episode_uuid_9f-01/metadata.json')).toBeNull();
    expect(parseVideoKey('batch-1/lead_id_ab12/stereo.mp4')).toBeNull();
    const refs = toVideoRefs('b', 'batch-1', [{ key: 'batch-1/lead_id_L2/episode_uuid_u2/stereo.mp4', size: 6e6 }, { key: 'batch-1/readme.txt', size: 10 }, { key: 'batch-1/lead_id_L1/episode_uuid_u1/stereo.mp4', size: 3e6 }]);
    expect(refs.map((r) => r.id)).toEqual(['aw__L1__u1', 'aw__L2__u2']);
    expect(refs[1].dur_est).toBeCloseTo(6, 5); // 6 MB at the default 8 Mbit/s guess
  });
  it('lists an S3-compatible bucket page by page', async () => {
    const seen: Record<string, unknown>[] = [];
    const st = await createS3Storage({
      send: async (cmd: { input: Record<string, unknown> }) => {
        seen.push(cmd.input);
        if (cmd.input.Delimiter) return { CommonPrefixes: [{ Prefix: 'batch-2/' }, { Prefix: 'batch-1/' }] };
        return cmd.input.ContinuationToken
          ? { Contents: [{ Key: 'batch-1/lead_id_b/episode_uuid_2/stereo.mp4', Size: 20 }], IsTruncated: false }
          : { Contents: [{ Key: 'batch-1/lead_id_a/episode_uuid_1/stereo.mp4', Size: 10 }], IsTruncated: true, NextContinuationToken: 't2' };
      },
    });
    expect(await st.listFolders('awign')).toEqual(['batch-1', 'batch-2']);
    const objs = await st.listObjects('awign', 'batch-1');
    expect(objs).toHaveLength(2);
    expect(seen.at(-1)).toMatchObject({ Bucket: 'awign', Prefix: 'batch-1/', ContinuationToken: 't2' });
  });
});

describe('labels from metadata', () => {
  it('accepts the common spellings and lets metadata win over the vision model', () => {
    const meta = normMeta({ Environment_L1: 'Home', location: 'Home Kitchen', skill_group: 'Cooking', job_family: 'Cook', Difficulty: 'Hard', operator_id: 5017 });
    expect(meta).toMatchObject({ l1: 'Home', l2: 'Home Kitchen', skill: 'Cooking', job: 'Cook', diff: 'Hard', op: '5017' });
    const vision = VisionOut.parse({ work_kind: 'chopping', workspace: 'kitchen counter', layout: 'bench', objects: ['knife'], tools: [], materials: [], workflow: 'cut', difficulty: 'easy', environment_l1: 'Retail', scene_l3: 'counter' });
    const raw: Raw = { probe: { dur: 601.4, width: 1280, height: 720, fps: 30, frames: null }, quality: { blur: 0, dark: 0, bright: 0, dropped: 0, flags: [], static_share: 0.8 }, vision, meta, size: 1 };
    const e = assemble({ id: 'aw__L__u', lead: 'L', uuid: 'u', bucket: 'b', prefix: 'p', key: 'p/lead_id_L/episode_uuid_u/stereo.mp4' }, raw, [1, 2, 3, 0, 0, 4]);
    expect(e).toMatchObject({ l1: 'Home', l2: 'Home Kitchen', l3: 'counter', diff: 'Hard', fdiff: 'Easy', fmoment: null, dur: 601, source: 'b/p', rep: true });
    expect(e.quality).not.toHaveProperty('static_share');
  });
});

describe('vision output', () => {
  it('reads JSON through code fences and stray text, and tidies the fields', () => {
    expect(parseModelJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseModelJson('Here you go: {"a":{"b":2}} hope it helps')).toEqual({ a: { b: 2 } });
    expect(() => parseModelJson('no json here')).toThrow();
    const v = VisionOut.parse({ work_kind: '  Folding   garments ', workspace: 'x', layout: 'y', objects: 'shirt', tools: null, materials: ['cotton', ''], workflow: 'fold', difficulty: 'HARD', hard_moment: 'null', repetitive: 'true' });
    expect(v).toMatchObject({ work_kind: 'Folding garments', objects: ['shirt'], tools: [], materials: ['cotton'], difficulty: 'Hard', hard_moment: null, repetitive: true });
  });
});

describe('vocabulary and the pair model', () => {
  const v = (xs: number[]) => unit(xs);
  it('canonical labels ignore case, punctuation and list order', () => {
    expect(canon(' Long  Bench, along a wall. ')).toBe('long bench along a wall');
    expect(canon(['Scissors', 'iron', 'scissors'])).toBe('iron, scissors');
    expect(canon([])).toBe('');
  });
  it('joins a label to a close entry, starts a new one when nothing is close, and keeps empty at 0', () => {
    const vocab = new Vocab([], 0.86);
    const a = vocab.assign(0, 'tiled prep station', v([1, 0, 0]));
    expect(vocab.assign(0, 'tiled prep station', null)).toBe(a); // exact text needs no vector
    expect(vocab.assign(0, 'prep station with tiles', v([0.95, 0.2, 0]))).toBe(a); // cosine 0.98
    const b = vocab.assign(0, 'repair bench', v([0, 1, 0]));
    expect(b).not.toBe(a);
    expect(vocab.assign(1, 'tiled prep station', v([1, 0, 0]))).toBe(1); // ids are per thing
    expect(vocab.assign(3, '', null)).toBe(0);
    expect(vocab.fresh().map((e) => e.label).sort()).toEqual(['repair bench', 'tiled prep station', 'tiled prep station']);
    expect(vocab.get(0, a)!.n).toBe(3);
  });
  it('pair model: same id is very likely the same, similar labels are a maybe, unrelated ones are not', () => {
    const vocab = new Vocab([], 0.99);
    const ids = [vocab.assign(0, 'a', v([1, 0])), vocab.assign(0, 'b', v([0.8, 0.6])), vocab.assign(0, 'c', v([0, 1]))];
    const model = vocabPairModel(vocab, { same: 0.95, tau: 0.78, alpha: 18 });
    const ep = (id: string, w: number): PipeEpisode => ({ id, dur: 1, block: '', things: [w, 0, 0, 0, 0, 0] });
    expect(model(ep('x', ids[0]), ep('y', ids[0]))[0]).toBe(0.95);
    const near = model(ep('x', ids[0]), ep('y', ids[1]))[0], far = model(ep('x', ids[0]), ep('y', ids[2]))[0];
    expect(near).toBeGreaterThan(0.5); expect(near).toBeLessThan(0.9); expect(far).toBeLessThan(0.05);
    expect(model(ep('x', ids[0]), ep('y', ids[1]))).toEqual(model(ep('y', ids[1]), ep('x', ids[0]))); // symmetric
  });
});

describe('grouping at scale', () => {
  // the straightforward version: compare every pair in a block
  function pairwise(eps: PipeEpisode[], k: number, mask: number) {
    const p = eps.map((_, i) => i);
    const find = (x: number): number => { while (p[x] !== x) { p[x] = p[p[x]]; x = p[x]; } return x; };
    for (let a = 0; a < eps.length; a++) for (let b = a + 1; b < eps.length; b++)
      if (eps[a].block === eps[b].block && diffCount(eps[a], eps[b], mask) < k) { const ra = find(a), rb = find(b); if (ra !== rb) p[Math.max(ra, rb)] = Math.min(ra, rb); }
    const ids = new Map<number, number>(); return eps.map((_, i) => { const r = find(i); if (!ids.has(r)) ids.set(r, ids.size + 1); return ids.get(r)!; });
  }
  let seed = 7; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const eps: PipeEpisode[] = Array.from({ length: 400 }, (_, i) => ({ id: `e${i}`, dur: 300 + rnd(900), block: `b${rnd(3)}`, things: [rnd(6), rnd(3), rnd(4), rnd(3), rnd(2), rnd(3)] }));
  it('the bucketed grouping finds exactly the scenes that comparing every pair finds', () => {
    for (const mask of [63, 7, 45, 32]) for (let k = 1; k <= 6; k++) {
      if (k > [0, 1, 2, 3, 4, 5].filter((i) => mask & (1 << i)).length) break;
      expect(clusterRule(eps, k, mask)).toEqual(pairwise(eps, k, mask));
    }
  });
  it('large blocks look only at near misses and still find the same probable repeats', () => {
    for (const k of [2, 3, 4, 5]) {
      const scene = clusterRule(eps, k);
      expect(probableRepeatsAll(eps, [scene], [k], 63, sameProb, 0)[0]).toEqual(probableRepeatsAll(eps, [scene], [k], 63, sameProb)[0]);
    }
  });
});

describe.skipIf(!hasFfmpeg)('reading video with ffmpeg', () => {
  let root = '';
  let clips: Awaited<ReturnType<typeof makeSampleBucket>> = [], stereo: typeof clips = [], dark: typeof clips = [];
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'sc-test-'));
    clips = await makeSampleBucket(root, 'bkt', 'batch-1', { scenes: 2, repeats: 2 });
    stereo = await makeSampleBucket(root, 'bkt', 'stereo', { scenes: 1, repeats: 1, stereo: true, start: 50 });
    dark = await makeSampleBucket(root, 'bkt', 'dark', { scenes: 1, repeats: 1, dark: true, start: 60 });
  }, 120000);
  afterAll(async () => { if (root) await rm(root, { recursive: true, force: true }); });

  it('a local folder laid out like the bucket lists the same way', async () => {
    const st = createFsStorage(root);
    expect(await st.listFolders('bkt')).toEqual(['batch-1', 'dark', 'stereo']);
    const refs = toVideoRefs('bkt', 'batch-1', await st.listObjects('bkt', 'batch-1'));
    expect(refs).toHaveLength(4);
    expect(await st.readText('bkt', refs[0].key.replace('stereo.mp4', 'metadata.json'))).toContain('operator_id');
    expect(await st.readText('bkt', 'batch-1/nope.json')).toBeNull();
  });
  it('probes length and size, takes evenly spaced stills and grey copies', async () => {
    const p = await probe(clips[1].path);
    expect(p.dur).toBeCloseTo(clips[1].seconds, 0); expect(p.width).toBe(320); expect(p.fps).toBeCloseTo(10, 1);
    const s = await stills(clips[1].path, p, 6, 160);
    expect(s.jpegs).toHaveLength(6); expect(s.jpegs[0].subarray(0, 2).toString('hex')).toBe('ffd8'); // JPEG
    expect(s.grays[0]).toHaveLength(GRAY_W * GRAY_H);
    expect(s.times[0]).toBeCloseTo(p.dur / 12, 1);
    const q = quality(s.grays, p);
    expect(q.flags).toEqual([]); expect(q.static_share).toBe(1); // the sample clip is one picture
    expect(laplacianVar(s.grays[0])).toBeGreaterThan(40);
    // clips of the same scene give the same stills, clips of different scenes do not
    const same = await stills(clips[0].path, await probe(clips[0].path), 6, 160), other = await stills(clips[2].path, await probe(clips[2].path), 6, 160);
    expect(same.jpegs[0].equals(s.jpegs[0])).toBe(true); expect(other.jpegs[0].equals(s.jpegs[0])).toBe(false);
  }, 60000);
  it('flags a dark video and keeps only the left eye of side-by-side stereo', async () => {
    const pd = await probe(dark[0].path);
    expect(quality((await stills(dark[0].path, pd, 4, 160)).grays, pd).flags).toContain('dark');
    const ps = await probe(stereo[0].path);
    expect(ps.width).toBe(640); expect(leftEyeCrop(ps)).toContain('crop=iw/2');
    const mono = await stills(clips[0].path, await probe(clips[0].path), 2, 160), left = await stills(stereo[0].path, ps, 2, 160);
    let diff = 0; for (let i = 0; i < mono.grays[0].length; i++) diff += Math.abs(mono.grays[0][i] - left.grays[0][i]);
    expect(diff / mono.grays[0].length).toBeLessThan(6); // the left eye is the mono picture
  }, 60000);
  it('describes a video through an OpenAI-compatible endpoint and embeds labels', async () => {
    const stub = await startStubModels(0);
    const env = { ...process.env };
    Object.assign(process.env, { VISION_BASE_URL: stub.url, VISION_MODEL: 'stub', EMBED_BASE_URL: stub.url, EMBED_MODEL: 'stub' });
    try {
      const p = await probe(clips[0].path), s = await stills(clips[0].path, p, 4, 160);
      const a = await describeVideo(s.jpegs, p.dur, { l1: ['Home'], l2: ['Home Kitchen'], skill: ['Cooking'], job: ['Cook'] });
      expect(a.workspace).toBeTruthy(); expect(['Easy', 'Medium', 'Hard']).toContain(a.difficulty); expect(a.environment_l1).toBeTruthy();
      const p2 = await probe(clips[1].path), b = await describeVideo((await stills(clips[1].path, p2, 4, 160)).jpegs, p2.dur, null);
      expect(b.workspace).toBe(a.workspace); // same scene, same answer
      const [x, y, z] = await embed(['long bench', 'long bench', 'floor mat']);
      expect(Array.from(x)).toEqual(Array.from(y)); expect(Array.from(x)).not.toEqual(Array.from(z));
      let n = 0; for (const c of x) n += c * c; expect(n).toBeCloseTo(1, 5);
      expect(stub.calls.chat).toBe(2);
    } finally { process.env = env; await new Promise((r) => stub.server.close(r)); }
  }, 60000);
});
