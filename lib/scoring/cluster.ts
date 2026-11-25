// Pipeline-side grouping: turns per-episode "things" into scenes for a rule k and a set of counted things (mask),
// then orders repeats for removal and builds the /10 batch menu. A real pipeline swaps `sameProb` for a trained
// pairwise model; the rest stays.
import { internalScore, pRepeat } from './core';
import type { MenuRow, RuleStats } from './types';

export type PipeEpisode = { id: string; dur: number; block: string; things: number[] };

// deterministic pseudo-random in [0,1) from a string
export function hash01(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100000) / 100000;
}

// the model's probability that thing i is the same in both episodes (mock: equal values are very likely "same")
export function sameProb(a: PipeEpisode, b: PipeEpisode): number[] {
  return a.things.map((v, i) => {
    const noise = (hash01(`${a.id < b.id ? a.id : b.id}|${a.id < b.id ? b.id : a.id}|${i}`) - 0.5) * 0.16;
    return Math.max(0.01, Math.min(0.99, (v === b.things[i] ? 0.9 : 0.1) + noise));
  });
}

const bits = (mask: number) => [0, 1, 2, 3, 4, 5].filter((i) => mask & (1 << i));
export const diffCount = (a: PipeEpisode, b: PipeEpisode, mask = 63) => bits(mask).reduce((n, i) => n + (a.things[i] !== b.things[i] ? 1 : 0), 0);

class UF {
  p: number[];
  constructor(n: number) { this.p = Array.from({ length: n }, (_, i) => i); }
  find(x: number): number { while (this.p[x] !== x) { this.p[x] = this.p[this.p[x]]; x = this.p[x]; } return x; }
  union(a: number, b: number) { const ra = this.find(a), rb = this.find(b); if (ra !== rb) this.p[Math.max(ra, rb)] = Math.min(ra, rb); }
}

// two episodes are the same scene when fewer than k of the counted things differ; scenes = connected components
export function clusterRule(eps: PipeEpisode[], k: number, mask = 63) {
  const uf = new UF(eps.length), blocks = new Map<string, number[]>();
  eps.forEach((e, i) => blocks.set(e.block, [...(blocks.get(e.block) || []), i]));
  for (const idx of blocks.values())
    for (let x = 0; x < idx.length; x++)
      for (let y = x + 1; y < idx.length; y++)
        if (diffCount(eps[idx[x]], eps[idx[y]], mask) < k) uf.union(idx[x], idx[y]);
  // scene ids: 1.. in order of first appearance
  const ids = new Map<number, number>(); const scene = eps.map((_, i) => { const r = uf.find(i); if (!ids.has(r)) ids.set(r, ids.size + 1); return ids.get(r)!; });
  return scene;
}

// probable repeat in ANOTHER scene: the most likely look-alike that the grouping kept apart
export function probableRepeats(eps: PipeEpisode[], scene: number[], k: number, mask = 63) {
  const blocks = new Map<string, number[]>(); eps.forEach((e, i) => blocks.set(e.block, [...(blocks.get(e.block) || []), i]));
  const out: (string | null)[] = eps.map(() => null), m = bits(mask);
  for (const idx of blocks.values())
    for (const i of idx) {
      let best: [number, string] | null = null;
      for (const j of idx) {
        if (i === j || scene[i] === scene[j]) continue;
        const same = sameProb(eps[i], eps[j]), p = pRepeat(m.map((t) => 1 - same[t]), k);
        if (p >= 0.5 && (!best || p > best[0])) best = [p, eps[j].id];
      }
      out[i] = best ? best[1] : null;
    }
  return out;
}

// removal order: repeatedly take a repeat from the currently largest scene (the biggest entropy gain), shortest first.
// rank = step at which an episode goes; every scene's longest episode is never removed and gets rank = #repeats.
export function rankAndStats(eps: PipeEpisode[], scene: number[], k: number): { rank: number[]; stats: RuleStats } {
  const N = eps.length, groups = new Map<number, number[]>();
  scene.forEach((s, i) => groups.set(s, [...(groups.get(s) || []), i]));
  const queues = new Map<number, number[]>(); // repeats per scene, shortest first
  const sizes = new Map<number, number>();
  let keptSecs = 0, totalSecs = 0;
  groups.forEach((idx, s) => {
    const sorted = idx.slice().sort((a, b) => eps[b].dur - eps[a].dur || (eps[a].id < eps[b].id ? -1 : 1));
    keptSecs += eps[sorted[0]].dur;
    queues.set(s, sorted.slice(1).reverse());
    sizes.set(s, idx.length);
  });
  eps.forEach((e) => { totalSecs += e.dur; });
  const R = N - groups.size;
  const rank = new Array(N).fill(R);
  // max-heap on scene size
  const heap: number[] = [...groups.keys()].filter((s) => sizes.get(s)! > 1);
  const less = (a: number, b: number) => sizes.get(a)! < sizes.get(b)! || (sizes.get(a) === sizes.get(b) && a > b);
  const up = (i: number) => { while (i > 0) { const p = (i - 1) >> 1; if (less(heap[p], heap[i])) { [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } else break; } };
  const down = (i: number) => { for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && less(heap[m], heap[l])) m = l; if (r < heap.length && less(heap[m], heap[r])) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } };
  for (let i = (heap.length >> 1) - 1; i >= 0; i--) down(i);

  let n = N, S = 0; sizes.forEach((c) => { S += c * Math.log(c); });
  const score = () => (n ? (10 * Math.exp(Math.log(n) - S / n)) / n : 0);
  let hours = totalSecs / 3600;
  const curve: [number, number][] = [[score(), hours]];
  const trace: { score: number; hours: number }[] = [{ score: score(), hours }];
  let step = 0;
  while (heap.length) {
    const s = heap[0], q = queues.get(s)!, i = q.shift()!;
    rank[i] = step++;
    const c = sizes.get(s)!; S += -c * Math.log(c) + (c > 1 ? (c - 1) * Math.log(c - 1) : 0);
    sizes.set(s, c - 1); n--; hours -= eps[i].dur / 3600;
    if (c - 1 <= 1) { heap[0] = heap[heap.length - 1]; heap.pop(); if (heap.length) down(0); } else down(0);
    trace.push({ score: score(), hours });
  }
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

export function groupAll(eps: PipeEpisode[], mask = 63) {
  const out = [];
  for (let k = 1; k <= 6; k++) {
    if (k > bits(mask).length) break;
    const scene = clusterRule(eps, k, mask);
    const { rank, stats } = rankAndStats(eps, scene, k);
    const pr = probableRepeats(eps, scene, k, mask);
    out.push({ k, scene, rank, pr, stats });
  }
  return out;
}
