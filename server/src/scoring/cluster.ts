// Pipeline-side grouping: turns per-episode "things" into scenes for a rule k and a set of counted things (mask),
// then orders repeats for removal and builds the /10 batch menu. The pair model is passed in: the mock one lives here,
// the real one (lib/pipeline/real/vocab.ts) compares the embeddings of the things' labels.
import { internalScore } from './core';
import type { MenuRow, RuleStats } from './types';

export type PipeEpisode = { id: string; dur: number; block: string; things: number[] };

// deterministic pseudo-random in [0,1) from a string
export function hash01(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100000) / 100000;
}

// A pair model gives, for two episodes, the probability that each of the six things is the same in both.
export type PairModel = (a: PipeEpisode, b: PipeEpisode) => number[];

// the mock pair model: equal values are very likely "same", with a little deterministic noise
export const sameProb: PairModel = (a, b) =>
  a.things.map((v, i) => {
    const noise = (hash01(`${a.id < b.id ? a.id : b.id}|${a.id < b.id ? b.id : a.id}|${i}`) - 0.5) * 0.16;
    return Math.max(0.01, Math.min(0.99, (v === b.things[i] ? 0.9 : 0.1) + noise));
  });

const bits = (mask: number) => [0, 1, 2, 3, 4, 5].filter((i) => mask & (1 << i));
export const diffCount = (a: PipeEpisode, b: PipeEpisode, mask = 63) => bits(mask).reduce((n, i) => n + (a.things[i] !== b.things[i] ? 1 : 0), 0);

class UF {
  p: number[];
  constructor(n: number) { this.p = Array.from({ length: n }, (_, i) => i); }
  find(x: number): number { while (this.p[x] !== x) { this.p[x] = this.p[this.p[x]]; x = this.p[x]; } return x; }
  union(a: number, b: number) { const ra = this.find(a), rb = this.find(b); if (ra !== rb) this.p[Math.max(ra, rb)] = Math.min(ra, rb); }
}

// every way to choose r of the given positions
function subsets(pos: number[], r: number): number[][] {
  const out: number[][] = [];
  const go = (start: number, cur: number[]) => {
    if (cur.length === r) { out.push(cur.slice()); return; }
    for (let i = start; i <= pos.length - (r - cur.length); i++) { cur.push(pos[i]); go(i + 1, cur); cur.pop(); }
  };
  go(0, []);
  return out;
}

// buckets of episodes (by index) that share a block and the same values on some r of the counted things
function sharedBuckets(eps: PipeEpisode[], idx: number[], m: number[], r: number) {
  const buckets = new Map<string, number[]>();
  for (const S of subsets(m, r)) {
    const tag = S.join(',');
    for (const i of idx) {
      const e = eps[i]; let key = `${e.block}\u0001${tag}`;
      for (const t of S) key += `\u0001${e.things[t]}`;
      const b = buckets.get(key); if (b) b.push(i); else buckets.set(key, [i]);
    }
  }
  return buckets;
}

// Two episodes are the same scene when fewer than k of the counted things differ; scenes = connected components.
// "Fewer than k of m differ" means "at least r = m - k + 1 are equal", so two such episodes share their values on some
// r of the m things. Bucketing every episode under each of its r-subsets and joining each bucket finds exactly the same
// components as comparing every pair, in time linear in the number of episodes (at most 20 subsets each).
export function clusterRule(eps: PipeEpisode[], k: number, mask = 63) {
  const uf = new UF(eps.length), m = bits(mask), r = m.length - k + 1;
  const all = eps.map((_, i) => i);
  if (r <= 0) {
    // k is larger than the number of counted things: nothing can differ enough, a block is one scene
    const first = new Map<string, number>();
    eps.forEach((e, i) => { const f = first.get(e.block); if (f == null) first.set(e.block, i); else uf.union(f, i); });
  } else {
    for (const b of sharedBuckets(eps, all, m, r).values()) for (let j = 1; j < b.length; j++) uf.union(b[0], b[j]);
  }
  // scene ids: 1.. in order of first appearance
  const ids = new Map<number, number>();
  return eps.map((_, i) => { const root = uf.find(i); if (!ids.has(root)) ids.set(root, ids.size + 1); return ids.get(root)!; });
}

// P(fewer than k differ) for k = 1..m at once, from the per-thing probabilities of differing
function tails(q: number[]) {
  let dist = [1];
  for (const p of q) { const nd = new Array(dist.length + 1).fill(0); dist.forEach((v, j) => { nd[j] += v * (1 - p); nd[j + 1] += v * p; }); dist = nd; }
  const out: number[] = []; let c = 0;
  for (let j = 0; j < q.length; j++) { c += dist[j]; out.push(c); }
  return out; // out[k - 1] = P(fewer than k differ)
}

// Blocks up to this size compare every pair; larger ones only compare near misses (pairs that share all but one of the
// things a repeat would need), which is where probable repeats live.
export const PAIR_BLOCK_MAX = 1500;
const BUCKET_CAP = 300;

// Probable repeat in ANOTHER scene, for several rules in one pass: the most likely look-alike the grouping kept apart.
// scenes[j] is the scene id per episode under rule ks[j]. Returns one array of episode ids (or null) per rule.
export function probableRepeatsAll(eps: PipeEpisode[], scenes: number[][], ks: number[], mask = 63, model: PairModel = sameProb, blockMax = PAIR_BLOCK_MAX) {
  const m = bits(mask);
  const out: (string | null)[][] = ks.map(() => eps.map(() => null));
  const best: number[][] = ks.map(() => new Array(eps.length).fill(0));
  const consider = (i: number, j: number, only?: number) => {
    let t: number[] | null = null;
    for (let x = 0; x < ks.length; x++) {
      if (only != null && x !== only) continue;
      if (scenes[x][i] === scenes[x][j]) continue;
      if (!t) { const same = model(eps[i], eps[j]); t = tails(m.map((c) => 1 - same[c])); }
      const p = t[ks[x] - 1];
      if (p < 0.5) continue;
      if (p > best[x][i]) { best[x][i] = p; out[x][i] = eps[j].id; }
      if (p > best[x][j]) { best[x][j] = p; out[x][j] = eps[i].id; }
    }
  };
  const blocks = new Map<string, number[]>(); eps.forEach((e, i) => { const b = blocks.get(e.block); if (b) b.push(i); else blocks.set(e.block, [i]); });
  for (const idx of blocks.values()) {
    if (idx.length <= blockMax) { for (let a = 0; a < idx.length; a++) for (let b = a + 1; b < idx.length; b++) consider(idx[a], idx[b]); continue; }
    ks.forEach((k, x) => {
      const r = m.length - k; // one fewer shared thing than a repeat needs
      if (r <= 0) return;
      const seen = new Set<number>();
      for (const bucket of sharedBuckets(eps, idx, m, r).values()) {
        const b = bucket.length > BUCKET_CAP ? bucket.slice(0, BUCKET_CAP) : bucket;
        for (let p = 0; p < b.length; p++) for (let q2 = p + 1; q2 < b.length; q2++) {
          const key = b[p] * eps.length + b[q2];
          if (seen.has(key)) continue; seen.add(key);
          consider(b[p], b[q2], x);
        }
      }
    });
  }
  return out;
}

export const probableRepeats = (eps: PipeEpisode[], scene: number[], k: number, mask = 63, model: PairModel = sameProb) => probableRepeatsAll(eps, [scene], [k], mask, model)[0];

// Removal order for the /10 batches. Each step removes one repeat (never a scene's longest episode) and records the
// step as that episode's rank; every scene's longest episode gets rank = #repeats.
//   'value'   (default) take the repeat that costs the fewest hours for the score it buys: the largest
//             (score gain) / (episode hours) over every scene's shortest remaining repeat. The gain from a scene
//             depends only on its size, so scenes are bucketed by size and each bucket keeps its cheapest repeat on top.
//   'largest' the earlier approximation: always take from the currently largest scene, shortest first.
export type RankMethod = 'value' | 'largest';

class MinHeap {
  private h: number[] = [];
  constructor(private before: (a: number, b: number) => boolean) {}
  get size() { return this.h.length; }
  peek() { return this.h[0]; }
  push(x: number) { const h = this.h; h.push(x); let i = h.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (this.before(h[i], h[p])) { [h[i], h[p]] = [h[p], h[i]]; i = p; } else break; } }
  pop() {
    const h = this.h, top = h[0], last = h.pop()!;
    if (h.length) { h[0] = last; for (let i = 0; ;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < h.length && this.before(h[l], h[m])) m = l; if (r < h.length && this.before(h[r], h[m])) m = r; if (m === i) break; [h[m], h[i]] = [h[i], h[m]]; i = m; } }
    return top;
  }
}

export function rankAndStats(eps: PipeEpisode[], scene: number[], k: number, method: RankMethod = 'value'): { rank: number[]; stats: RuleStats } {
  const N = eps.length, groups = new Map<number, number[]>();
  scene.forEach((s, i) => groups.set(s, [...(groups.get(s) || []), i]));
  const queues = new Map<number, number[]>(); // repeats per scene, shortest first
  const sizes = new Map<number, number>();
  let totalSecs = 0;
  groups.forEach((idx, s) => {
    const sorted = idx.slice().sort((a, b) => eps[b].dur - eps[a].dur || (eps[a].id < eps[b].id ? -1 : 1));
    queues.set(s, sorted.slice(1).reverse());
    sizes.set(s, idx.length);
  });
  eps.forEach((e) => { totalSecs += e.dur; });
  const R = N - groups.size;
  const rank = new Array(N).fill(R);

  // score = 10 * exp(H) / n = 10 * exp(-S / n) with S = sum of c ln c over scene sizes
  let n = N, S = 0; sizes.forEach((c) => { S += c * Math.log(c); });
  const scoreOf = (s: number, m: number) => (m ? 10 * Math.exp(-s / m) : 0);
  const drop = (c: number) => -c * Math.log(c) + (c > 1 ? (c - 1) * Math.log(c - 1) : 0); // change in S when a scene of size c loses one
  let hours = totalSecs / 3600;
  const trace: { score: number; hours: number }[] = [{ score: scoreOf(S, n), hours }];
  const head = (s: number) => eps[queues.get(s)![0]].dur;
  const cheaper = (a: number, b: number) => head(a) < head(b) || (head(a) === head(b) && a < b);
  const larger = (a: number, b: number) => sizes.get(a)! > sizes.get(b)! || (sizes.get(a) === sizes.get(b) && a < b);

  // 'value': one heap of scenes per scene size, cheapest next repeat on top; 'largest': a single heap, largest scene on top
  const buckets = new Map<number, MinHeap>();
  const put = (s: number) => {
    const c = method === 'value' ? sizes.get(s)! : 0;
    let h = buckets.get(c); if (!h) buckets.set(c, (h = new MinHeap(method === 'value' ? cheaper : larger)));
    h.push(s);
  };
  groups.forEach((_, s) => { if (sizes.get(s)! > 1) put(s); });

  const next = (): number | null => {
    if (method === 'largest') { const h = buckets.get(0); return h && h.size ? h.pop() : null; }
    const cur = scoreOf(S, n);
    let best: { c: number; s: number; v: number } | null = null;
    buckets.forEach((h, c) => {
      if (!h.size) return;
      const s = h.peek(), v = (scoreOf(S + drop(c), n - 1) - cur) / Math.max(eps[queues.get(s)![0]].dur, 1e-9);
      if (!best || v > best.v + 1e-15 || (Math.abs(v - best.v) <= 1e-15 && (c > best.c || (c === best.c && s < best.s)))) best = { c, s, v };
    });
    if (!best) return null;
    return buckets.get((best as { c: number }).c)!.pop();
  };

  for (let step = 0, s = next(); s != null; s = next(), step++) {
    const i = queues.get(s)!.shift()!, c = sizes.get(s)!;
    rank[i] = step;
    S += drop(c); sizes.set(s, c - 1); n--; hours -= eps[i].dur / 3600;
    if (c - 1 > 1) put(s);
    trace.push({ score: scoreOf(S, n), hours });
  }

  const curve: [number, number][] = [[trace[0].score, trace[0].hours]];
  const every = Math.max(1, Math.floor(trace.length / 250));
  trace.forEach((t, i) => { if (i && (i % every === 0 || i === trace.length - 1)) curve.push([+t.score.toFixed(3), +t.hours.toFixed(1)]); });
  const menu: MenuRow[] = [];
  for (let t = 1; t <= 10; t++) {
    const cut = trace.findIndex((x) => x.score >= t - 1e-9);
    const c = cut < 0 ? trace.length - 1 : cut;
    menu.push({ target: t, score: +trace[c].score.toFixed(2), episodes: N - c, hours: +trace[c].hours.toFixed(1), share: +(trace[c].hours / (totalSecs / 3600)).toFixed(3), cut: c, scenes: groups.size });
  }
  const sizeList = [...groups.values()].map((g) => g.length).sort((a, b) => b - a);
  const eff = Math.exp(Math.log(N) - sizeList.reduce((a, c) => a + c * Math.log(c), 0) / N);
  return {
    rank,
    stats: {
      k, scenes: groups.size, score: +internalScore(sizeList).toFixed(3), eff: +eff.toFixed(1), repeats: R,
      largest: sizeList[0] || 0, top10: sizeList.slice(0, 10).reduce((a, b) => a + b, 0), menu, curve,
    },
  };
}

export function groupAll(eps: PipeEpisode[], mask = 63, model: PairModel = sameProb, method: RankMethod = 'value') {
  const ks: number[] = [];
  for (let k = 1; k <= 6 && k <= bits(mask).length; k++) ks.push(k);
  const scenes = ks.map((k) => clusterRule(eps, k, mask));
  const prs = probableRepeatsAll(eps, scenes, ks, mask, model);
  return ks.map((k, x) => { const { rank, stats } = rankAndStats(eps, scenes[x], k, method); return { k, scene: scenes[x], rank, pr: prs[x], stats }; });
}
