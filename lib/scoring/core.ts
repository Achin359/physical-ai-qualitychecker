// The scoring engine: every formula in PRD section 5. Pure functions, no DOM, no DB.
import type { BuyerConfig, Dim, Episode, Formulas, MenuRow, RuleStats } from './types';
import { DEFAULT_FORMULAS } from './types';

// ---------- grouping: how an episode maps to a scene under the active rule ----------
export type Grouping = {
  key: string; // cache key
  k: number;
  scene: (e: Episode) => number;
  rank: (e: Episode) => number;
  pr: (e: Episode) => string | null;
};

export const ruleGrouping = (k: number): Grouping => ({
  key: `all_k${k}`,
  k,
  scene: (e) => e.scene[k - 1],
  rank: (e) => e.rank[k - 1],
  pr: (e) => e.pr[k - 1] ?? null,
});

// a custom set of things (mask) comes from the server as arrays indexed by episode position
export type Combo = { mask: number; k: number; scene: number[]; rank: number[]; pr: (string | null)[]; stats: RuleStats };
export const comboGrouping = (c: Combo): Grouping => ({
  key: `m${c.mask}_k${c.k}`,
  k: c.k,
  scene: (e) => c.scene[e.idx],
  rank: (e) => c.rank[e.idx],
  pr: (e) => c.pr[e.idx] ?? null,
});

// ---------- scenes ----------
export type Scene = { id: number; n: number; eps: Episode[]; hours: number; lead: Episode; name: string; kind: string };

const byLongest = (a: Episode, b: Episode) => b.dur - a.dur || (a.id < b.id ? -1 : 1);

export function groupScenes(eps: Episode[], g: Grouping): { list: Scene[]; byId: Map<number, Scene> } {
  const m = new Map<number, Scene>();
  for (const e of eps) {
    const s = g.scene(e);
    let sc = m.get(s);
    if (!sc) m.set(s, (sc = { id: s, n: 0, eps: [], hours: 0, lead: e, name: '', kind: '' }));
    sc.eps.push(e);
    sc.hours += e.dur / 3600;
  }
  const list = [...m.values()].sort((a, b) => b.eps.length - a.eps.length || b.hours - a.hours);
  list.forEach((sc, i) => {
    sc.eps.sort((a, b) => g.rank(b) - g.rank(a) || byLongest(a, b));
    sc.n = i + 1;
    sc.lead = sc.eps.slice().sort(byLongest)[0];
  });
  nameScenes(list);
  return { list, byId: new Map(list.map((s) => [s.id, s])) };
}

const topOf = (vals: (string | undefined)[]) => {
  const c = new Map<string, number>();
  for (let v of vals) { v = (v || '').trim().toLowerCase(); if (v) c.set(v, (c.get(v) || 0) + 1); }
  return [...c.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([v]) => v);
};
const cap = (t: string) => (t ? t[0].toUpperCase() + t.slice(1) : t);

// most common work kind + the longest episode's workspace; collisions get "· scene N"
export function nameScenes(list: Scene[]) {
  for (const s of list) {
    s.kind = topOf(s.eps.map((e) => e.card.work_kind))[0] || '';
    s.name = `${cap(s.kind || s.lead.l3 || 'Scene')}${s.lead.card.workspace ? ` · ${s.lead.card.workspace}` : ''}`;
  }
  const seen = new Map<string, Scene[]>();
  for (const s of list) { const k = s.name.toLowerCase(); seen.set(k, [...(seen.get(k) || []), s]); }
  for (const same of seen.values()) if (same.length > 1) same.forEach((s) => { s.name += ` · scene ${s.n}`; });
}

// ---------- 5.1 hours-kept share ----------
export function keptShare(eps: Episode[], g: Grouping) {
  const best = new Map<number, number>();
  let total = 0;
  for (const e of eps) { total += e.dur; const s = g.scene(e); if ((best.get(s) || 0) < e.dur) best.set(s, e.dur); }
  let kept = 0; best.forEach((v) => { kept += v; });
  return { kept: kept / 3600, total: total / 3600, share: total ? kept / total : 0, scenes: best.size };
}

// ---------- 5.2 the buyer's scale ----------
export const buyerScore = (cfg: BuyerConfig, share: number) => Math.min(cfg.scale, cfg.line.a + cfg.line.b * share);
export const shareFor = (cfg: BuyerConfig, score: number) => (score - cfg.line.a) / cfg.line.b;

// ---------- 5.2b re-fitting the line when the buyer scores another delivery ----------
// Ordinary least squares of the buyer's score on the hours-kept share. fit_max_err is the largest miss on the points
// used; loo_max_err the largest miss on a point when the line is fitted without it (needs 3+ points).
export type FitPoint = { share: number; client: number };
export type LineFit = { a: number; b: number; fit_max_err: number; loo_max_err: number | null; n: number };

function ols(pts: FitPoint[]) {
  const n = pts.length, mx = pts.reduce((a, p) => a + p.share, 0) / n, my = pts.reduce((a, p) => a + p.client, 0) / n;
  const sxx = pts.reduce((a, p) => a + (p.share - mx) ** 2, 0);
  if (n < 2 || sxx < 1e-12) return null;
  const b = pts.reduce((a, p) => a + (p.share - mx) * (p.client - my), 0) / sxx;
  return { a: my - b * mx, b };
}

export function fitLine(points: FitPoint[]): LineFit | null {
  const pts = points.filter((p) => Number.isFinite(p.share) && Number.isFinite(p.client));
  const f = ols(pts);
  if (!f) return null;
  const miss = (l: { a: number; b: number }, p: FitPoint) => Math.abs(l.a + l.b * p.share - p.client);
  let loo: number | null = null;
  if (pts.length >= 3) {
    loo = 0;
    for (let i = 0; i < pts.length; i++) { const l = ols(pts.filter((_, j) => j !== i)); if (!l) { loo = null; break; } loo = Math.max(loo, miss(l, pts[i])); }
  }
  return { a: f.a, b: f.b, fit_max_err: Math.max(...pts.map((p) => miss(f, p))), loo_max_err: loo, n: pts.length };
}

// the config with the line re-fitted on its ground truth; unchanged when the points cannot carry a rising line
export function refit(cfg: BuyerConfig, ground_truth: BuyerConfig['ground_truth'] = cfg.ground_truth): { cfg: BuyerConfig; fit: LineFit | null; ok: boolean; why?: string } {
  const fit = fitLine(ground_truth);
  if (!fit) return { cfg, fit, ok: false, why: 'Needs at least two scored deliveries with different hours-kept shares.' };
  if (fit.b <= 0) return { cfg, fit, ok: false, why: 'These points give a line that falls as diversity rises; check the scores and shares.' };
  const r1 = (x: number) => Math.round(x * 10) / 10, r4 = (x: number) => Math.round(x * 1e4) / 1e4;
  return {
    ok: true, fit,
    cfg: { ...cfg, ground_truth, line: { a: r4(fit.a), b: r4(fit.b) }, fit_max_err: r1(fit.fit_max_err), loo_max_err: r1(fit.loo_max_err ?? fit.fit_max_err) },
  };
}

// ---------- 5.3 internal score out of 10 ----------
// eff = exp(Shannon entropy of scene sizes) = the effective number of evenly filmed scenes; score = 10 * eff / N
export function effOf(sizes: Iterable<number>) {
  let n = 0, s = 0;
  for (const c of sizes) { if (c > 0) { n += c; s += c * Math.log(c); } }
  return n ? { eff: Math.exp(Math.log(n) - s / n), n } : { eff: 0, n: 0 };
}
export const internalScore = (sizes: Iterable<number>) => { const { eff, n } = effOf(sizes); return n ? (10 * eff) / n : 0; };

// ---------- 5.4 batches ----------
export const inBatch = (e: Episode, row: MenuRow, g: Grouping) => g.rank(e) >= row.cut;
export const menuRows = (st: RuleStats) => { const lo = Math.floor(Math.round(st.score * 10) / 10) + 1; return st.menu.filter((m) => m.target >= lo && m.target <= 10); };
export const keptTargets = (e: Episode, st: RuleStats, g: Grouping) => menuRows(st).filter((r) => inBatch(e, r, g)).map((r) => r.target);

// ---------- 5.5 removal sequence and plans ----------
export type Repeat = { e: Episode; scene: number; keep: Episode };
export function repeatsOf(eps: Episode[], g: Grouping): Repeat[] {
  const m = new Map<number, Episode[]>();
  for (const e of eps) { const s = g.scene(e); m.set(s, [...(m.get(s) || []), e]); }
  const out: Repeat[] = [];
  m.forEach((list, s) => { const sorted = list.slice().sort(byLongest); sorted.slice(1).forEach((e) => out.push({ e, scene: s, keep: sorted[0] })); });
  return out.sort((x, y) => y.e.dur - x.e.dur || (x.e.id < y.e.id ? -1 : 1));
}

export type Removal = { lead: string; eps: { e: Episode; scene: number; keep: Episode | null; was_longest: boolean }[]; hours: number; kept: number; total: number; share: number };
export type Leads = Map<string, Episode[]>;
export const leadsOf = (eps: Episode[]): Leads => { const m: Leads = new Map(); for (const e of eps) m.set(e.lead, [...(m.get(e.lead) || []), e]); return m; };

// walk the repeats longest first and drop the whole lead each belongs to; when a scene loses its longest, the next takes over
export function removalSeq(eps: Episode[], g: Grouping) {
  const KS = keptShare(eps, g), leads = leadsOf(eps);
  const sorted = new Map<number, Episode[]>();
  for (const e of eps) { const s = g.scene(e); sorted.set(s, [...(sorted.get(s) || []), e]); }
  sorted.forEach((l) => l.sort(byLongest));
  const removed = new Set<string>();
  const longest = (s: number) => (sorted.get(s) || []).find((e) => !removed.has(e.id)) || null;
  let total = KS.total, kept = KS.kept;
  const seq: Removal[] = [];
  for (const r of repeatsOf(eps, g)) {
    if (removed.has(r.e.id)) continue;
    const rm: Removal = { lead: r.e.lead, eps: [], hours: 0, kept: 0, total: 0, share: 0 };
    for (const e of (leads.get(r.e.lead) || [r.e]).filter((x) => !removed.has(x.id))) {
      const s = g.scene(e), was = longest(s);
      removed.add(e.id);
      total -= e.dur / 3600; rm.hours += e.dur / 3600;
      if (was && was.id === e.id) { const nx = longest(s); kept += ((nx ? nx.dur : 0) - e.dur) / 3600; }
      rm.eps.push({ e, scene: s, keep: longest(s), was_longest: !!(was && was.id === e.id) });
    }
    rm.kept = kept; rm.total = total; rm.share = total ? kept / total : 0;
    seq.push(rm);
  }
  return { seq, kept0: KS.kept, total0: KS.total };
}

export type Plan = {
  target: number; now: number; kept: number; total: number; share_needed: number; already: boolean; by_removal: boolean;
  leads: Removal[]; removeIds: Set<string>; hours_removed: number; hours_left: number; score_after: number; add_hours: number | null;
};

export function plan(cfg: BuyerConfig, eps: Episode[], g: Grouping, target: number, seq = removalSeq(eps, g)): Plan {
  const KS = keptShare(eps, g), s = shareFor(cfg, target), now = buyerScore(cfg, KS.share);
  const p: Plan = { target, now, kept: KS.kept, total: KS.total, share_needed: s, already: target <= now + 1e-9, by_removal: s < 1 - 1e-9, leads: [], removeIds: new Set(), hours_removed: 0, hours_left: KS.total, score_after: now, add_hours: null };
  if (p.already) return p;
  if (p.by_removal) {
    let last: Removal | null = null;
    for (const rm of seq.seq) {
      if ((last ? last.share : KS.share) >= s - 1e-9) break;
      p.leads.push(rm); rm.eps.forEach((x) => p.removeIds.add(x.e.id)); p.hours_removed += rm.hours; last = rm;
    }
    p.hours_left = last ? last.total : KS.total;
    p.score_after = buyerScore(cfg, last ? last.share : KS.share);
    // adding h hours of new, distinct scenes: (K + h) / (T + h) = s
    p.add_hours = Math.max(0, (s * KS.total - KS.kept) / (1 - s));
  }
  return p;
}

export const targetList = (cfg: BuyerConfig, now: number) => {
  const lo = Math.floor(now) + 1, hi = Math.min(cfg.scale, Math.max(lo + 3, Math.floor(cfg.ceiling) + 1));
  const out: number[] = []; for (let t = lo; t <= hi; t++) out.push(t); return out;
};

// (score, hours left) along the removal sequence, keeping only new highs (a lead can lower the score for a step)
export function planFrontier(cfg: BuyerConfig, seq: ReturnType<typeof removalSeq>) {
  const pts: [number, number][] = [[buyerScore(cfg, seq.total0 ? seq.kept0 / seq.total0 : 0), seq.total0], ...seq.seq.map((r) => [buyerScore(cfg, r.share), r.total] as [number, number])];
  let hi = -Infinity;
  return pts.filter(([v]) => (v > hi + 1e-9 ? ((hi = v), true) : false));
}

// ---------- 5.6 the buyer's scorecard ----------
export const tkey = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const known = (v: unknown) => v != null && v !== '' && String(v).toLowerCase() !== 'unknown';
export const diffOf = (e: Episode) => e.fdiff || e.diff; // the buyer grades the footage

export function expH(counts: Map<string, number>) {
  let n = 0; counts.forEach((v) => { n += v; }); if (!n) return 0;
  let h = 0; counts.forEach((v) => { if (v) { const p = v / n; h -= p * Math.log(p); } });
  return Math.exp(h);
}

export function tvDist(counts: Map<string, number>, targets?: Record<string, number>) {
  let n = 0; counts.forEach((v) => { n += v; });
  const T = new Map(Object.entries(targets || {}).map(([k, v]) => [tkey(k), v]));
  if (!n || !T.size) return 1;
  let st = 0; T.forEach((v) => { st += v; }); if (!st) return 1;
  let d = 0;
  for (const k of new Set([...counts.keys(), ...T.keys()])) d += Math.abs((counts.get(k) || 0) / n - (T.get(k) || 0) / st);
  return d / 2;
}

export function countsOf(list: Episode[], get: (e: Episode) => string) {
  const m = new Map<string, number>();
  for (const e of list) { const v = get(e); if (known(v)) { const k = tkey(v); m.set(k, (m.get(k) || 0) + 1); } }
  return m;
}

export const diffBar = (cfg: BuyerConfig) => {
  const d = Object.fromEntries(Object.entries(cfg.caps.difficulty || {}).map(([k, v]) => [tkey(k), v]));
  return { easy: d.easy ?? 20, medium: d.medium ?? 30 };
};

export type Area = { key: string; name: string; v: number | null; max: number; exact: boolean; band?: number };
// total = every area over 170; total_ex_style leaves the style area out (it is the same constant for any selection
// until a measured value is set), so it only moves with things the selection changes
export type Scorecard = { n: number; hours: number; share: number; scenes: number; areas: Area[]; total: number; total_ex_style: number; style_measured: boolean; easy: number; med: number; hard: number; rep: number | null; l1: Map<string, number> };

export function scorecard(cfg: BuyerConfig, list: Episode[], gBuyer: Grouping, repLoaded = true): Scorecard | null {
  const F: Formulas = cfg.formulas || DEFAULT_FORMULAS, n = list.length;
  if (!n) return null;
  const ks = keptShare(list, gBuyer);
  const vis = Math.max(0, Math.min(40, buyerScore(cfg, ks.share)));
  const c = {
    l1: countsOf(list, (e) => e.l1), l2: countsOf(list, (e) => e.l2), l3: countsOf(list, (e) => e.l3),
    skill: countsOf(list, (e) => e.skill), job: countsOf(list, (e) => e.job),
  };
  const env = F.env.a * expH(c.l1) + F.env.b * (1 - tvDist(c.l1, cfg.targets.l1));
  const l2 = F.l2.a * expH(c.l2) + F.l2.b * (1 - tvDist(c.l2, cfg.targets.l2));
  const l3 = F.l3.a * expH(c.l3);
  const sk = (F.skill.a * expH(c.skill)) / F.skill.n, jb = (F.job.a * expH(c.job)) / F.job.n;
  const dc = countsOf(list, diffOf), bar = diffBar(cfg);
  const easy = (100 * (dc.get('easy') || 0)) / n, med = (100 * (dc.get('medium') || 0)) / n, hard = (100 * (dc.get('hard') || 0)) / n;
  const dq = 20 * Math.exp(-F.difficulty.k1 * Math.max(0, easy - bar.easy) - F.difficulty.k2 * Math.max(0, med - bar.medium));
  const rep = repLoaded ? list.filter((e) => e.rep).length / n : null;
  const req = rep == null ? null : Math.min(10, F.requirements.base - F.requirements.pen * Math.max(0, 100 * rep - 20) + F.requirements.capture);
  const task = F.task.a * expH(c.l3) * F.task.scale + F.task.b * F.task.cover;
  const areas: Area[] = [
    { key: 'visual', name: 'Visual diversity', v: vis, max: 40, exact: true, band: cfg.loo_max_err },
    { key: 'env', name: 'Environment diversity', v: Math.min(10, env), max: 10, exact: true },
    { key: 'l2', name: 'L2 location diversity', v: Math.min(10, l2), max: 10, exact: true },
    { key: 'l3', name: 'L3 scene diversity', v: Math.min(10, l3), max: 10, exact: true },
    { key: 'skill', name: 'Skill diversity', v: Math.min(10, sk), max: 10, exact: true },
    { key: 'job', name: 'Job diversity', v: Math.min(10, jb), max: 10, exact: true },
    { key: 'task', name: 'Task diversity', v: Math.min(10, task), max: 10, exact: false },
    { key: 'diff', name: 'Difficulty quality', v: dq, max: 20, exact: true },
    { key: 'req', name: 'Requirements quality', v: req, max: 10, exact: false },
    { key: 'style', name: 'Style quality', v: Math.max(0, Math.min(40, F.style.ref)), max: 40, exact: !!F.style.measured },
  ];
  const pts = areas.reduce((a, x) => a + (x.v || 0), 0), style = areas[areas.length - 1];
  return {
    n, hours: ks.total, share: ks.share, scenes: ks.scenes, areas, total: (100 * pts) / F.total,
    total_ex_style: (100 * (pts - (style.v || 0))) / (F.total - style.max), style_measured: !!F.style.measured, easy, med, hard, rep, l1: c.l1,
  };
}

// ---------- 5.7 probability a pair is a repeat ----------
// P(fewer than k of the counted things differ), each differing independently with probability q[i]
export function pRepeat(q: number[], k: number) {
  let dist = [1];
  for (const p of q) {
    const nd = new Array(dist.length + 1).fill(0);
    dist.forEach((v, j) => { nd[j] += v * (1 - p); nd[j + 1] += v * p; });
    dist = nd;
  }
  return dist.slice(0, k).reduce((a, b) => a + b, 0);
}
export const closeNote = (grouped: boolean, p: number | null) =>
  p == null ? '' : !grouped && p >= 0.65 ? 'Looks like a repeat but kept in a separate scene' : grouped && p < 0.35 ? 'Grouped together though the things mostly differ' : p >= 0.35 && p < 0.65 ? 'Close call' : '';

// ---------- 5.8 categories, caps ----------
export type CatRow = { key: string; label: string; n: number; hours: number; rep_n: number; rep_hours: number; share: number; target: number | null; cap: number | null; over: boolean; pull: number; pull_hours: number; under: boolean };
export const DIM_GET: Record<Dim | 'diff', (e: Episode) => string> = { l1: (e) => e.l1, l2: (e) => e.l2, l3: (e) => e.l3, skill: (e) => e.skill, job: (e) => e.job, diff: diffOf };

export function catStats(cfg: BuyerConfig, eps: Episode[], dim: Dim | 'diff', repeatIds: Set<string>): CatRow[] {
  const get = DIM_GET[dim], N = eps.length, m = new Map<string, CatRow>();
  for (const e of eps) {
    const v = get(e), key = known(v) ? tkey(v) : 'unknown';
    let c = m.get(key);
    if (!c) m.set(key, (c = { key, label: known(v) ? v : 'No label', n: 0, hours: 0, rep_n: 0, rep_hours: 0, share: 0, target: null, cap: null, over: false, pull: 0, pull_hours: 0, under: false }));
    c.n++; c.hours += e.dur / 3600;
    if (repeatIds.has(e.id)) { c.rep_n++; c.rep_hours += e.dur / 3600; }
  }
  const T = dim === 'diff' ? cfg.caps.difficulty : cfg.targets[dim as Dim] || {};
  const C = dim === 'diff' ? {} : cfg.caps.next_delivery[dim as Dim] || {};
  const Tk = new Map(Object.entries(T).map(([k, v]) => [tkey(k), { label: k, v }]));
  const Ck = new Map(Object.entries(C).map(([k, v]) => [tkey(k), v]));
  Tk.forEach((t, key) => { if (!m.has(key)) m.set(key, { key, label: t.label, n: 0, hours: 0, rep_n: 0, rep_hours: 0, share: 0, target: null, cap: null, over: false, pull: 0, pull_hours: 0, under: false }); });
  const list = [...m.values()];
  for (const c of list) {
    c.share = N ? c.n / N : 0;
    c.target = Tk.has(c.key) ? Tk.get(c.key)!.v : null;
    c.cap = Ck.has(c.key) ? Ck.get(c.key)! : dim === 'l1' && c.key !== 'unknown' ? cfg.caps.env_max : null;
    c.over = c.cap != null && 100 * c.share > c.cap + 1e-9;
    const f = (c.cap ?? 0) / 100;
    c.pull = c.over ? Math.ceil((c.n - f * N) / (1 - f)) : 0;
    c.pull_hours = c.pull ? c.pull * (c.hours / Math.max(1, c.n)) : 0;
    c.under = c.target != null && 100 * c.share < c.target - 0.5;
  }
  return list.sort((a, b) => b.n - a.n || (a.label < b.label ? -1 : 1));
}

export function concentration(rows: CatRow[]) {
  const l = rows.filter((c) => c.key !== 'unknown' && c.n > 0).map((c) => c.share).sort((a, b) => b - a);
  return { labels: l.length, top1: l[0] || 0, top5: l.slice(0, 5).reduce((a, b) => a + b, 0), top10: l.slice(0, 10).reduce((a, b) => a + b, 0) };
}

// ---------- scene status at the buyer's rule (for Select) ----------
export type EpStatus = { scene: number; sceneN: number; size: number; longest: boolean; only: boolean };
export function sceneStatus(eps: Episode[], g: Grouping) {
  const S = groupScenes(eps, g), m = new Map<string, EpStatus>();
  for (const s of S.list) s.eps.slice().sort(byLongest).forEach((e, i) => m.set(e.id, { scene: s.id, sceneN: s.n, size: s.eps.length, longest: i === 0, only: s.eps.length === 1 }));
  return m;
}

// ---------- 5.9 best-hours lead picker ----------
export const BEST_W = {
  overall: { vis: 1.0, hard: 0.8, rar: 0.6, rep: 0.4 },
  visual: { vis: 1.0, hard: 0.1, rar: 0.2, rep: 0.3 },
  difficulty: { vis: 0.3, hard: 1.5, rar: 0.2, rep: 0.2 },
} as const;
export type Objective = keyof typeof BEST_W;
export type HardBy = 'cust' | 'own' | 'both';
export const HARD_BY: Record<HardBy, (e: Episode) => boolean> = {
  cust: (e) => tkey(diffOf(e)) === 'hard',
  own: (e) => tkey(e.diff) === 'hard',
  both: (e) => tkey(diffOf(e)) === 'hard' && tkey(e.diff) === 'hard',
};

export type Stage = { leads: Set<string>; hours: number; hard: boolean };

export function bestHours(cfg: BuyerConfig, eps: Episode[], status: Map<string, EpStatus>, stages: Stage[], obj: Objective = 'overall', by: HardBy = 'cust') {
  const w = BEST_W[obj], isHard = HARD_BY[by], cust = by === 'cust';
  const all = new Set<string>(); stages.forEach((s) => s.leads.forEach((l) => all.add(l)));
  type L = { id: string; eps: Episode[]; dur: number; hard: number; chard: number; rep: number };
  const byLead = new Map<string, L>();
  for (const e of eps) {
    if (!all.has(e.lead)) continue;
    let L = byLead.get(e.lead);
    if (!L) byLead.set(e.lead, (L = { id: e.lead, eps: [], dur: 0, hard: 0, chard: 0, rep: 0 }));
    L.eps.push(e); L.dur += e.dur;
    if (isHard(e)) L.hard += e.dur;
    if (HARD_BY.cust(e)) L.chard += e.dur;
    if (e.rep) L.rep += e.dur;
  }
  const dims: Dim[] = ['l1', 'l2', 'l3', 'skill', 'job'];
  const tgt = Object.fromEntries(dims.map((d) => {
    const t = cfg.targets[d] || {}; const sum = Object.values(t).reduce((a, b) => a + b, 0);
    return [d, new Map(Object.entries(t).map(([k, v]) => [tkey(k), sum ? v / sum : 0]))];
  })) as Record<Dim, Map<string, number>>;
  const counts = Object.fromEntries(dims.map((d) => [d, new Map<string, number>()])) as Record<Dim, Map<string, number>>;
  const sceneMax = new Map<number | string, number>(), chosen = new Set<string>();
  let n = 0, secs = 0, hardSecs = 0, custSecs = 0;
  const sid = (e: Episode) => status.get(e.id)?.scene ?? e.id;

  const value = (L: L) => {
    const tmp = new Map<number | string, number>(); let kept = 0;
    for (const e of L.eps) { const s = sid(e), cur = Math.max(sceneMax.get(s) || 0, tmp.get(s) || 0); kept += Math.max(0, e.dur - cur); tmp.set(s, Math.max(cur, e.dur)); }
    let rar = 0, m = 0;
    for (const e of L.eps) for (const d of dims) {
      const v = DIM_GET[d](e); if (!known(v)) continue;
      const k = tkey(v), c = counts[d].get(k) || 0, share = n ? c / n : 0, t = tgt[d].get(k);
      rar += t != null ? Math.max(0, t - share) / Math.max(t, 0.01) : 1 / (1 + c); m++;
    }
    rar = m ? Math.min(1, rar / m) : 0;
    return w.vis * (kept / L.dur) + w.hard * ((L.hard + (cust ? 0 : 0.5 * L.chard)) / L.dur) + w.rar * rar - w.rep * (L.rep / L.dur);
  };
  const add = (L: L) => {
    chosen.add(L.id); secs += L.dur; hardSecs += L.hard; custSecs += L.chard;
    for (const e of L.eps) {
      n++; const s = sid(e); sceneMax.set(s, Math.max(sceneMax.get(s) || 0, e.dur));
      for (const d of dims) { const v = DIM_GET[d](e); if (known(v)) { const k = tkey(v); counts[d].set(k, (counts[d].get(k) || 0) + 1); } }
    }
  };
  for (const st of stages) {
    const want = Math.max(0, st.hours) * 3600, reached = () => (st.hard ? hardSecs >= want : secs >= want);
    let rest = [...byLead.values()].filter((L) => st.leads.has(L.id) && !chosen.has(L.id) && L.dur > 0);
    while (!reached() && rest.length) {
      const scored = rest.map((L) => [value(L), L] as const).sort((a, b) => b[0] - a[0] || b[1].dur - a[1].dur);
      const K = Math.max(1, Math.round(rest.length / 50)); let taken = 0;
      for (const [, L] of scored) { if (reached() || taken >= K) break; add(L); taken++; }
      rest = rest.filter((L) => !chosen.has(L.id));
    }
  }
  return { ids: eps.filter((e) => chosen.has(e.lead)).map((e) => e.id), leads: chosen.size, hours: secs / 3600, hard_hours: hardSecs / 3600, cust_hard_hours: custSecs / 3600 };
}

// ---------- 5.10 within the caps ----------
export function withinCaps(cfg: BuyerConfig, eps: Episode[], status: Map<string, EpStatus>) {
  const ids = new Set(eps.map((e) => e.id));
  const caps = cfg.caps.next_delivery.l1 || {};
  if (!Object.keys(caps).length) return ids;
  const leads = leadsOf(eps), byL1 = new Map<string, Episode[]>();
  for (const e of eps) { const k = tkey(e.l1); byL1.set(k, [...(byL1.get(k) || []), e]); }
  let N = ids.size;
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    for (const [label, capPct] of Object.entries(caps)) {
      const k = tkey(label);
      const list = (byL1.get(k) || []).slice().sort((a, b) => Number(status.get(a.id)?.longest) - Number(status.get(b.id)?.longest) || a.dur - b.dur);
      let have = list.filter((x) => ids.has(x.id)).length;
      for (const e of list) {
        if ((100 * have) / N <= capPct + 1e-9) break;
        if (!ids.has(e.id)) continue;
        for (const x of leads.get(e.lead) || [e]) if (ids.has(x.id)) { ids.delete(x.id); N--; if (tkey(x.l1) === k) have--; }
        changed = true;
      }
    }
    if (!changed) break;
  }
  return ids;
}

// ---------- display ----------
export const fmtH = (h: number | null | undefined) => (h == null ? 'n/a' : h === 0 ? '0 h' : h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h >= 100 ? `${Math.round(h).toLocaleString('en-US')} h` : h >= 10 ? `${h.toFixed(0)} h` : `${h.toFixed(1)} h`);
export const pct = (x: number | null | undefined) => (x == null || isNaN(x) ? 'n/a' : x > 0 && x < 0.095 ? `${(100 * x).toFixed(1)}%` : `${Math.round(100 * x)}%`);
export const num = (n: number) => Number(n).toLocaleString('en-US');
export const sc10 = (s: number | null | undefined) => (s == null ? 'n/a' : s < 0.995 ? s.toFixed(2) : s < 9.995 && Math.round(s * 10) >= 100 ? '9.9' : (Math.round(s * 10) / 10).toFixed(1));
export const sc40 = (x: number | null | undefined) => (x == null || isNaN(x) ? 'n/a' : (Math.round(x * 10) / 10).toFixed(1));
export const mmss = (t: number) => { t = Math.max(0, Math.round(t)); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; };
export const plural = (n: number, w: string, p?: string) => `${num(n)} ${n === 1 ? w : p || w + 's'}`;
