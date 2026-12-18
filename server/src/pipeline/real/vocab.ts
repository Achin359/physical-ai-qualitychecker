// The vocabulary turns the vision model's free-text description of each of the six things into a category id, so
// "are these two episodes the same scene" becomes "do fewer than k ids differ". A label joins an existing entry when
// its text matches exactly or its embedding is close enough; otherwise it becomes a new entry. Pure: no DB, no network.
import type { PairModel } from '../../scoring/cluster';

export type VocabEntry = { param: number; id: number; label: string; vec: Float32Array; n: number; fresh?: boolean };

// one canonical string per thing: lower case, single spaces; lists are de-duplicated and sorted so order does not matter
export function canon(v: string | string[] | undefined | null): string {
  const clean = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s/-]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (Array.isArray(v)) return [...new Set(v.map(clean).filter(Boolean))].sort().join(', ');
  return clean(v || '');
}

export const dot = (a: Float32Array, b: Float32Array) => { let s = 0; const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) s += a[i] * b[i]; return s; };

export class Vocab {
  private byParam = new Map<number, VocabEntry[]>();
  private exact = new Map<string, VocabEntry>();
  private byId = new Map<string, VocabEntry>();
  constructor(entries: VocabEntry[] = [], readonly sim = Number(process.env.VOCAB_SIM || 0.86)) { for (const e of entries) this.add(e); }
  private add(e: VocabEntry) {
    const l = this.byParam.get(e.param); if (l) l.push(e); else this.byParam.set(e.param, [e]);
    this.exact.set(`${e.param}|${e.label}`, e); this.byId.set(`${e.param}|${e.id}`, e);
  }
  get(param: number, id: number) { return this.byId.get(`${param}|${id}`); }
  size(param?: number) { return param == null ? this.byId.size : (this.byParam.get(param) || []).length; }
  fresh() { return [...this.byId.values()].filter((e) => e.fresh); }
  touched() { return [...this.byId.values()].filter((e) => !e.fresh && (e as VocabEntry & { dirty?: boolean }).dirty); }

  // the id for a label: exact text, else the nearest entry at or above the similarity bar, else a new entry.
  // An empty label (e.g. no tools) is id 0 for every episode.
  assign(param: number, label: string, vec: Float32Array | null): number {
    if (!label) return 0;
    const hit = this.exact.get(`${param}|${label}`);
    if (hit) { hit.n++; (hit as VocabEntry & { dirty?: boolean }).dirty = true; return hit.id; }
    const list = this.byParam.get(param) || [];
    if (vec) {
      let best: VocabEntry | null = null, bs = -1;
      for (const e of list) { const s = dot(e.vec, vec); if (s > bs) { bs = s; best = e; } }
      if (best && bs >= this.sim) { best.n++; (best as VocabEntry & { dirty?: boolean }).dirty = true; this.exact.set(`${param}|${label}`, best); return best.id; }
    }
    const id = list.reduce((m, e) => Math.max(m, e.id), 0) + 1;
    this.add({ param, id, label, vec: vec || new Float32Array(0), n: 1, fresh: true });
    return id;
  }
}

// The pair model for real data: the chance that thing i is the same in two episodes.
// Same id: PAIR_SAME (they were judged the same when the vocabulary was built). Different ids: a logistic curve on the
// cosine similarity of the two labels, centred at PAIR_TAU. These three numbers are starting points, not a trained
// model: calibrate them on pairs a person has judged (see docs/PIPELINE.md).
export function vocabPairModel(vocab: Vocab, o: { same?: number; tau?: number; alpha?: number } = {}): PairModel {
  const same = o.same ?? Number(process.env.PAIR_SAME || 0.95), tau = o.tau ?? Number(process.env.PAIR_TAU || 0.78), alpha = o.alpha ?? Number(process.env.PAIR_ALPHA || 18);
  return (a, b) => a.things.map((v, i) => {
    const w = b.things[i];
    if (v === w) return same;
    const ea = vocab.get(i, v), eb = vocab.get(i, w);
    if (!ea || !eb || !ea.vec.length || !eb.vec.length) return 0.05; // one side empty (e.g. no tools) or unknown
    const p = 1 / (1 + Math.exp(-alpha * (dot(ea.vec, eb.vec) - tau)));
    return Math.max(0.01, Math.min(0.9, p));
  });
}
