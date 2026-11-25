import { describe, expect, it } from 'vitest';
import {
  bestHours, buyerScore, catStats, concentration, expH, groupScenes, internalScore, keptShare, plan, pRepeat,
  removalSeq, ruleGrouping, sceneStatus, scorecard, shareFor, targetList, tvDist, withinCaps, effOf, fmtH, pct, sc10,
} from '../lib/scoring/core';
import { clusterRule, groupAll, rankAndStats, type PipeEpisode } from '../lib/scoring/cluster';
import { DEFAULT_FORMULAS, type BuyerConfig, type Episode } from '../lib/scoring/types';

const cfg: BuyerConfig = {
  scale: 40, rule: 3, line: { a: -15.4309, b: 83.2992 }, ceiling: 40, fit_max_err: 4.7, loo_max_err: 6,
  formulas: DEFAULT_FORMULAS,
  targets: { l1: { Home: 50, Retail: 50 } },
  caps: { env_max: 20, top5_max: 60, top10_max: 85, min_envs: 15, difficulty: { Easy: 0, Medium: 0, Hard: 100 }, next_delivery: { l1: { Home: 50 } } },
  ground_truth: [],
};

let seq = 0;
// scene ids are the same for every rule in these fixtures unless given
function ep(o: Omit<Partial<Episode>, 'scene'> & { scene?: number | number[] }): Episode {
  const i = seq++;
  const sc = o.scene == null ? i + 1000 : o.scene;
  return {
    idx: i, id: o.id || `e${i}`, lead: o.lead || `L${i}`, uuid: `u${i}`, dur: o.dur ?? 600,
    l1: o.l1 ?? 'Home', l2: o.l2 ?? 'Kitchen', l3: o.l3 ?? 'Counter', skill: o.skill ?? 'Cooking', job: o.job ?? 'Cook',
    diff: o.diff ?? 'Hard', fdiff: o.fdiff ?? null, fmoment: null, op: 'op1', task: 't', desc: '',
    q: { blur: 0, dark: 0, bright: 0, dropped: 0, flags: [] }, card: { work_kind: 'cooking', workspace: 'kitchen' },
    rep: o.rep ?? false,
    scene: Array.isArray(sc) ? sc : [sc, sc, sc, sc, sc, sc],
    rank: o.rank ?? [0, 0, 0, 0, 0, 0],
    pr: [null, null, null, null, null, null],
  };
}
const g3 = ruleGrouping(3);

describe('5.2 buyer scale line', () => {
  it('reproduces the fitted points from the live customer.json', () => {
    expect(buyerScore(cfg, 0.4233)).toBeCloseTo(19.83, 1); // Submission 15 Oct: line 19.8
    expect(buyerScore(cfg, 0.4406)).toBeCloseTo(21.27, 1); // Batch 6: line 21.3
  });
  it('caps at the scale and inverts', () => {
    expect(buyerScore(cfg, 1)).toBe(40);
    expect(shareFor(cfg, 19.7)).toBeCloseTo(0.4217, 3);
    expect(buyerScore(cfg, shareFor(cfg, 25))).toBeCloseTo(25, 9);
  });
});

describe('5.1 hours-kept share', () => {
  it('keeps only the longest episode of each scene', () => {
    const eps = [ep({ scene: 1, dur: 3600 }), ep({ scene: 1, dur: 1800 }), ep({ scene: 2, dur: 3600 })];
    const k = keptShare(eps, g3);
    expect(k.kept).toBe(2); expect(k.total).toBe(2.5); expect(k.share).toBeCloseTo(0.8); expect(k.scenes).toBe(2);
  });
});

describe('5.3 internal score', () => {
  it('10 = no repeats, 5 = every scene twice, 2 = five times', () => {
    expect(internalScore([1, 1, 1, 1])).toBeCloseTo(10);
    expect(internalScore([2, 2, 2])).toBeCloseTo(5);
    expect(internalScore([5, 5])).toBeCloseTo(2);
  });
  it('matches the live rule-3 numbers: score = 10 * eff / N', () => {
    const { eff, n } = effOf([3, 1, 1, 7, 2]);
    expect((10 * eff) / n).toBeCloseTo(internalScore([3, 1, 1, 7, 2]), 9);
  });
});

describe('5.5 removal sequence and plans', () => {
  const eps = [
    ep({ scene: 1, dur: 3600, lead: 'A' }), ep({ scene: 1, dur: 2400, lead: 'B' }), ep({ scene: 1, dur: 1200, lead: 'C' }),
    ep({ scene: 2, dur: 3600, lead: 'D' }), ep({ scene: 2, dur: 3000, lead: 'E' }),
    ep({ scene: 3, dur: 1800, lead: 'F' }),
  ];
  it('drops whole leads, longest repeat first, and the share rises', () => {
    const s = removalSeq(eps, g3);
    expect(s.seq.map((r) => r.lead)).toEqual(['E', 'B', 'C']);
    expect(s.seq.at(-1)!.share).toBeCloseTo(1);
    for (let i = 1; i < s.seq.length; i++) expect(s.seq[i].share).toBeGreaterThanOrEqual(s.seq[i - 1].share);
  });
  it('a lead holding a scene\'s longest episode hands "kept" to the next longest', () => {
    const e2 = [ep({ scene: 7, dur: 3600, lead: 'X' }), ep({ scene: 8, dur: 3600, lead: 'X' }), ep({ scene: 8, dur: 1800, lead: 'Y' }), ep({ scene: 7, dur: 3000, lead: 'Z' })];
    const s = removalSeq(e2, g3);
    // first repeat is Z's 3000 s in scene 7; then Y's 1800 s
    expect(s.seq[0].lead).toBe('Z');
    expect(s.seq.at(-1)!.kept).toBeCloseTo(2, 5);
  });
  it('plans reach the target, and the add-hours figure solves (K + h) / (T + h) = s', () => {
    const now = buyerScore(cfg, keptShare(eps, g3).share);
    const t = Math.floor(now) + 5;
    const p = plan(cfg, eps, g3, t);
    expect(p.score_after).toBeGreaterThanOrEqual(t - 1e-6);
    const s = shareFor(cfg, t);
    expect((p.kept + p.add_hours!) / (p.total + p.add_hours!)).toBeCloseTo(s, 9);
  });
  it('flags a target already reached', () => {
    expect(plan(cfg, eps, g3, 1).already).toBe(true);
  });
  it('offers targets from floor(now)+1', () => {
    expect(targetList(cfg, 19.7)[0]).toBe(20);
    expect(targetList({ ...cfg, ceiling: 25 }, 19.7).at(-1)).toBe(26);
  });
});

describe('5.6 scorecard', () => {
  it('expH is the effective number of categories; TV is 0 on target, 1 when disjoint', () => {
    expect(expH(new Map([['a', 5], ['b', 5], ['c', 5], ['d', 5]]))).toBeCloseTo(4);
    expect(expH(new Map([['a', 9]]))).toBeCloseTo(1);
    expect(tvDist(new Map([['home', 1], ['retail', 1]]), { Home: 50, Retail: 50 })).toBeCloseTo(0);
    expect(tvDist(new Map([['lab', 4]]), { Home: 50, Retail: 50 })).toBeCloseTo(1);
  });
  it('difficulty: 100% hard scores 20, 50% easy against a 0% bar costs exp(-0.01382 * 50)', () => {
    const allHard = scorecard(cfg, [ep({ diff: 'Hard' }), ep({ diff: 'Hard' })], g3)!;
    expect(allHard.areas.find((a) => a.key === 'diff')!.v).toBeCloseTo(20);
    const half = scorecard(cfg, [ep({ diff: 'Easy' }), ep({ diff: 'Hard' })], g3)!;
    expect(half.areas.find((a) => a.key === 'diff')!.v).toBeCloseTo(20 * Math.exp(-0.01382 * 50), 6);
  });
  it('the footage grade wins over the collector label', () => {
    const c = scorecard(cfg, [ep({ diff: 'Easy', fdiff: 'Hard' })], g3)!;
    expect(c.hard).toBe(100);
  });
  it('overall = 100 * points / 170 and every area is capped at its max', () => {
    const c = scorecard(cfg, Array.from({ length: 30 }, (_, i) => ep({ l1: i % 2 ? 'Home' : 'Retail', skill: `s${i}`, job: `j${i}` })), g3)!;
    const pts = c.areas.reduce((a, x) => a + (x.v || 0), 0);
    expect(c.total).toBeCloseTo((100 * pts) / 170);
    c.areas.forEach((a) => expect(a.v!).toBeLessThanOrEqual(a.max + 1e-9));
    expect(c.areas.find((a) => a.key === 'env')!.v).toBeCloseTo(0.257 * 2 + 5.71, 6); // two envs exactly on target
  });
  it('requirements: 40% repetitive costs 0.0375 per point over 20', () => {
    const list = Array.from({ length: 10 }, (_, i) => ep({ rep: i < 4 }));
    expect(scorecard(cfg, list, g3)!.areas.find((a) => a.key === 'req')!.v).toBeCloseTo(7.5 - 0.0375 * 20 + 1.8);
  });
});

describe('5.7 repeat probability', () => {
  it('is a Poisson-binomial tail', () => {
    expect(pRepeat([0, 0, 0, 0, 0, 0], 3)).toBeCloseTo(1);
    expect(pRepeat([1, 1, 1, 1, 1, 1], 3)).toBeCloseTo(0);
    expect(pRepeat([0.5, 0.5], 1)).toBeCloseTo(0.25); // neither differs
    expect(pRepeat([0.5, 0.5], 2)).toBeCloseTo(0.75); // at most one differs
  });
});

describe('5.8 categories and caps', () => {
  it('pull = ceil((n - cN) / (1 - c)) brings the category to its cap', () => {
    const eps = [...Array.from({ length: 8 }, () => ep({ l1: 'Home' })), ...Array.from({ length: 2 }, () => ep({ l1: 'Retail' }))];
    const home = catStats(cfg, eps, 'l1', new Set()).find((c) => c.key === 'home')!;
    expect(home.cap).toBe(50); expect(home.over).toBe(true); expect(home.pull).toBe(6);
    expect((8 - 6) / (10 - 6)).toBeLessThanOrEqual(0.5);
    expect(concentration(catStats(cfg, eps, 'l1', new Set())).top1).toBeCloseTo(0.8);
  });
});

describe('5.9 / 5.10 pickers', () => {
  const eps = [
    ...Array.from({ length: 6 }, (_, i) => ep({ scene: 1, dur: 3600, lead: `rep${i}`, l1: 'Home' })),
    ...Array.from({ length: 6 }, (_, i) => ep({ scene: 100 + i, dur: 3600, lead: `fresh${i}`, l1: 'Retail' })),
  ];
  const st = sceneStatus(eps, g3);
  it('bestHours prefers fresh scenes and stops at the hours asked', () => {
    const r = bestHours(cfg, eps, st, [{ leads: new Set(eps.map((e) => e.lead)), hours: 6, hard: false }], 'visual');
    expect(r.hours).toBeGreaterThanOrEqual(6);
    const picked = new Set(r.ids.map((id) => eps.find((e) => e.id === id)!.lead));
    expect([...picked].filter((l) => l.startsWith('fresh')).length).toBeGreaterThanOrEqual(5);
  });
  it('a hard stage stops on hard hours', () => {
    const mix = [ep({ lead: 'h1', diff: 'Hard', dur: 7200 }), ep({ lead: 'e1', diff: 'Easy', dur: 7200 }), ep({ lead: 'h2', diff: 'Hard', dur: 7200 })];
    const s2 = sceneStatus(mix, g3);
    const r = bestHours(cfg, mix, s2, [{ leads: new Set(['h1', 'h2']), hours: 2, hard: true }, { leads: new Set(['e1']), hours: 4, hard: false }]);
    expect(r.hard_hours).toBeGreaterThanOrEqual(2); expect(r.hours).toBeGreaterThanOrEqual(4);
  });
  it('withinCaps brings each capped environment to its cap', () => {
    const ids = withinCaps(cfg, eps, st);
    const kept = eps.filter((e) => ids.has(e.id));
    expect(kept.filter((e) => e.l1 === 'Home').length / kept.length).toBeLessThanOrEqual(0.5);
  });
});

describe('pipeline grouping', () => {
  const P = (id: string, things: number[], dur = 600, block = 'b'): PipeEpisode => ({ id, dur, block, things });
  it('same scene when fewer than k things differ; components chain', () => {
    const eps = [P('a', [1, 1, 1, 1, 1, 1]), P('b', [1, 1, 1, 1, 1, 2]), P('c', [1, 1, 1, 1, 3, 2]), P('d', [9, 9, 9, 9, 9, 9])];
    expect(new Set(clusterRule(eps, 1)).size).toBe(4);
    const s2 = clusterRule(eps, 2); expect(s2[0]).toBe(s2[1]); expect(s2[1]).toBe(s2[2]); expect(s2[3]).not.toBe(s2[0]);
  });
  it('higher k never splits scenes; menu targets are monotone', () => {
    const eps = Array.from({ length: 80 }, (_, i) => P(`x${i}`, [i % 3, i % 4, i % 5, i % 2, i % 7, i % 3], 300 + (i % 9) * 60, `b${i % 4}`));
    const all = groupAll(eps);
    for (let k = 1; k < all.length; k++) expect(all[k].stats.scenes).toBeLessThanOrEqual(all[k - 1].stats.scenes);
    for (const r of all) for (let t = 1; t < 10; t++) expect(r.stats.menu[t].cut).toBeGreaterThanOrEqual(r.stats.menu[t - 1].cut);
  });
  it('ranks: longest of each scene is never removed', () => {
    const eps = [P('a', [1, 1, 1, 1, 1, 1], 900), P('b', [1, 1, 1, 1, 1, 1], 300), P('c', [2, 2, 2, 2, 2, 2], 100)];
    const scene = clusterRule(eps, 3);
    const { rank, stats } = rankAndStats(eps, scene, 3);
    expect(stats.repeats).toBe(1); expect(rank).toEqual([1, 0, 1]);
  });
});

describe('scene grouping in the browser', () => {
  it('ranks scenes by size and names them', () => {
    const eps = [ep({ scene: 5 }), ep({ scene: 5 }), ep({ scene: 6 })];
    const S = groupScenes(eps, g3);
    expect(S.list[0].id).toBe(5); expect(S.list[0].n).toBe(1); expect(S.list[0].name).toContain('Cooking');
  });
});

describe('display helpers', () => {
  it('formats like the original', () => {
    expect(fmtH(0.5)).toBe('30 min'); expect(fmtH(9.68)).toBe('9.7 h'); expect(fmtH(9682.3)).toBe('9,682 h');
    expect(pct(0.05)).toBe('5.0%'); expect(pct(0.42)).toBe('42%');
    expect(sc10(9.996)).toBe('10.0'); expect(sc10(9.96)).toBe('9.9'); expect(sc10(0.42)).toBe('0.42');
  });
});
