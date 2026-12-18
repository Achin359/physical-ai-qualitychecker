// Page views for a submission's report: Overview, Plan, Categories, Scenes, Episodes, Quality.
// Every number on those pages is computed here; the browser receives results only.
import type * as A from '../../../shared/api';
import { episodeDetail, nearScenes } from '../report';
import {
  buyerScore, catStats, closeNote, concentration, inBatch, keptShare, keptTargets, menuRows, plan, planFrontier,
  pRepeat, repeatsOf, scorecard, targetList, type Plan as PlanT,
} from '../scoring/core';
import { everythingRow } from '../scoring/overview';
import { PARAMS, type Dim, type Episode } from '../scoring/types';
import { listVersions, activeVersion } from '../model';
import { HttpError, scopeInfo, type Ctx } from '../state';
import { diffOf, epRow, page, tkey } from './common';
import { PARAM_LABEL } from '../../../shared/format';

const planRow = (p: PlanT): A.PlanRow => ({
  target: p.target, already: p.already, by_removal: p.by_removal, leads: p.leads.length, episodes: p.removeIds.size,
  hours_removed: p.hours_removed, hours_left: p.hours_left, add_hours: p.add_hours, score_after: p.score_after,
});

const capsOf = (c: Ctx): A.Caps => ({ env_max: c.cfg.caps.env_max, top5_max: c.cfg.caps.top5_max, top10_max: c.cfg.caps.top10_max, min_envs: c.cfg.caps.min_envs, difficulty: c.cfg.caps.difficulty });

// the set's visual-diversity score under every model version (the hard-only line scores the hard-graded part)
export async function versionScores(c: Ctx): Promise<A.VersionScore[]> {
  const act = await activeVersion();
  const all = keptShare(c.eps, c.gBuyer).share;
  const hard = c.eps.filter((e) => tkey(diffOf(e)) === 'hard');
  const hardShare = hard.length ? keptShare(hard, c.gBuyer).share : null;
  return (await listVersions()).map((v) => {
    const share = v.scope === 'hard' ? hardShare : all;
    return {
      id: v.id, name: v.name, family: v.family, scope: v.scope, active: v.id === act.id,
      score: share == null ? null : Math.max(0, Math.min(c.cfg.scale, v.line.a + v.line.b * share)), band: v.loo_max_err,
      basis: v.scope === 'hard' ? `the ${hard.length} episodes graded hard from the footage` : 'the whole set',
    };
  });
}

export async function overview(c: Ctx): Promise<A.Overview> {
  const { cfg, eps, g, stats, scenes, custOK, hours } = c;
  const ks = keptShare(eps, g), now = buyerScore(cfg, ks.share);
  const seq = custOK ? c.seq() : null;
  const plans = seq ? targetList(cfg, now).map((t) => plan(cfg, eps, g, t, seq)) : [];
  const S = scenes.list;
  const l1 = catStats(cfg, eps, 'l1', new Set()).filter((x) => x.n);
  const card = custOK ? scorecard(cfg, eps, c.gBuyer) : null;
  const V = c.R.versions.at(-1);
  const rows = [everythingRow(stats, eps.length, hours), ...menuRows(stats)];
  const next = plans.find((p) => p.by_removal && !p.already) || null;
  const FLAGS = ['blurry', 'dark', 'overexposed', 'dropped frames'];
  return {
    scope: scopeInfo(c), cust: custOK, rule: c.vq.k, fitted_rule: cfg.rule, scale: cfg.scale,
    headline: {
      score40: Math.max(0, now), band: cfg.loo_max_err, fit: cfg.fit_max_err, deliveries: cfg.ground_truth.length, model: (await activeVersion()).name,
      scenes: ks.scenes, leads: new Set(eps.map((e) => e.lead)).size, episodes: eps.length, hours, repeat_share: 1 - ks.share,
      internal10: stats.score, eff: stats.eff, overall100: card?.total ?? null, overall_ex_style: card?.total_ex_style ?? null,
    },
    versions: custOK ? await versionScores(c) : [],
    next_step: next ? { target: next.target, leads: next.leads.length, hours_removed: next.hours_removed, hours_left: next.hours_left, add_hours: next.add_hours, score_after: next.score_after } : null,
    targets: plans.map(planRow),
    frontier: seq ? thin(planFrontier(cfg, seq), 300) : [], dots: plans.filter((p) => p.by_removal).map((p) => ({ t: p.target, score: p.score_after, hours: p.hours_left, leads: p.leads.length })),
    curve: stats.curve,
    largest: S.slice(0, 6).map((s) => ({ id: s.id, n: s.n, name: s.name, eps: s.eps.length, share: s.eps.length / Math.max(1, eps.length) })),
    filmed: [['Filmed once', S.filter((s) => s.eps.length === 1).length], ['2 to 3 times', S.filter((s) => s.eps.length >= 2 && s.eps.length <= 3).length], ['4 to 9 times', S.filter((s) => s.eps.length >= 4 && s.eps.length <= 9).length], ['10 or more times', S.filter((s) => s.eps.length >= 10).length]],
    scenes_total: S.length,
    l1: l1.slice(0, 6).map((x) => ({ label: x.label, share: x.share })), l1_count: l1.length,
    flags: FLAGS.map((f) => ({ flag: f, n: eps.filter((e) => e.q.flags.includes(f)).length })), flagged: eps.filter((e) => e.q.flags.length).length,
    batches: c.scoped || c.pool ? null : rows.map((r) => ({ target: r.target, score: r.score, episodes: r.episodes, hours: r.hours, share: r.hours / Math.max(1e-9, hours), may_repeat: eps.filter((e) => (r.target === 'all' || inBatch(e, r as any, g)) && g.pr(e)).length })),
    version: V ? { number: V.number, snapshot: String(V.snapshot), hours_processed: V.hours_processed, note: V.note } : null,
    repeats: repeatsOf(eps, g).length,
  };
}

// a long curve thinned to about n points for drawing (the last point is kept)
const thin = <T>(pts: T[], n: number) => pts.filter((_, i) => i % Math.max(1, Math.floor(pts.length / n)) === 0 || i === pts.length - 1);

export function planView(c: Ctx, t0: number | null, pg: number): A.Plan {
  const { cfg, eps, g, custOK, scenes } = c;
  const ks = keptShare(eps, g), now = buyerScore(cfg, ks.share), ts = custOK ? targetList(cfg, now) : [];
  const reps = new Set(repeatsOf(eps, g).map((r) => r.e.id));
  const over = (['l1', 'l2', 'l3', 'skill'] as Dim[]).flatMap((d) => catStats(cfg, eps, d, reps).filter((x) => x.over).map((x) => ({ ...x, dim: d }))).sort((a, b) => b.pull_hours - a.pull_hours);
  const conc = concentration(catStats(cfg, eps, 'l1', reps));
  const under = (['l1', 'skill'] as Dim[]).map((d) => ({ dim: d, rows: catStats(cfg, eps, d, reps).filter((x) => x.under).sort((a, b) => b.target! - 100 * b.share - (a.target! - 100 * a.share)).slice(0, 8) }));
  const base = { scope: scopeInfo(c), cust: custOK, rule: c.vq.k, targets: ts, caps: capsOf(c), conc, over, under };
  const t = t0 != null && ts.includes(t0) ? t0 : ts[0];
  if (!custOK || !t) return { ...base, plan: null };
  const p = plan(cfg, eps, g, t, c.seq());
  const by = (dim: Dim) => { const m = new Map<string, number>(); p.leads.forEach((rm) => rm.eps.forEach((x) => { const v = (x.e as any)[dim] || 'No label'; m.set(v, (m.get(v) || 0) + x.e.dur / 3600); })); return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 7); };
  return {
    ...base,
    plan: {
      target: t, now: p.now, total: p.total, repeats_hours: p.total - p.kept, leads_now: new Set(eps.map((e) => e.lead)).size, episodes_now: eps.length,
      by_removal: p.by_removal, leads: p.leads.length, episodes: p.removeIds.size, hours_removed: p.hours_removed, hours_left: p.hours_left, score_after: p.score_after, add_hours: p.add_hours, ceiling: cfg.ceiling,
      where: p.leads.length ? (['l1', 'l2', 'skill'] as Dim[]).map((d) => ({ dim: d, title: { l1: 'Environment', l2: 'Location', skill: 'Skill group' }[d as 'l1']!, rows: by(d) })) : [],
      page: page(p.leads, pg).map((rm) => ({
        lead: rm.lead, name: epRow(c, rm.eps[0].e).name, episodes: rm.eps.length, hours: rm.hours, first: epRow(c, rm.eps[0].e), keep: rm.eps[0].keep ? epRow(c, rm.eps[0].keep) : null,
        scenes: [...new Set(rm.eps.map((x) => x.scene))].map((s) => { const sc = scenes.byId.get(s); return sc ? { id: s, n: sc.n, size: sc.eps.length } : null; }).filter(Boolean) as { id: number; n: number; size: number }[],
        env: `${rm.eps[0].e.l1} › ${rm.eps[0].e.l2}`,
      })),
      total_leads: p.leads.length,
    },
  };
}

const DIMS = ['l1', 'l2', 'l3', 'skill', 'job', 'diff'] as const;
export function categories(c: Ctx, dim: string, pg: number): A.Categories {
  if (!(DIMS as readonly string[]).includes(dim)) throw new HttpError(400, 'Unknown category');
  const reps = new Set(repeatsOf(c.eps, c.g).map((r) => r.e.id));
  const rows = catStats(c.cfg, c.eps, dim as Dim | 'diff', reps);
  return { scope: scopeInfo(c), dim, rows: page(rows, pg), total: rows.length, conc: concentration(catStats(c.cfg, c.eps, 'l1', reps)), caps: capsOf(c) };
}

export function scenesView(c: Ctx, pg: number): A.Scenes {
  const S = c.scenes.list;
  return { scope: scopeInfo(c), rule: c.vq.k, total: S.length, rows: page(S, pg).map((s) => ({ id: s.id, n: s.n, name: s.name, eps: s.eps.length, hours: s.hours, share: s.hours / Math.max(1e-9, c.hours), strip: s.eps.slice(0, 4).map((e) => epRow(c, e)) })) };
}

export async function sceneView(c: Ctx, id: number, pg: number): Promise<A.SceneDetail> {
  const s = c.scenes.byId.get(id);
  if (!s) throw new HttpError(404, 'No such scene under this rule.');
  const top = (f: 'work_kind' | 'workspace') => { const m = new Map<string, number>(); s.eps.forEach((e) => { const v = e.card[f]; if (v) m.set(v, (m.get(v) || 0) + 1); }); return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5); };
  let near: A.SceneDetail['near'] = null;
  if (c.custOK) {
    near = (await nearScenes(c.R.slug, id, c.vq.k)).map((n) => {
      const o = c.scenes.byId.get(n.scene); if (!o) return null;
      const a = c.R.byId.get(n.here), b = c.R.byId.get(n.there);
      return { scene: n.scene, n: o.n, name: o.name, eps: o.eps.length, hours: o.hours, p: n.p, differ: n.same.filter((x: number) => x < 0.5).length, note: closeNote(false, n.p), same: n.same, a: a ? epRow(c, a) : null, b: b ? epRow(c, b) : null };
    }).filter(Boolean) as NonNullable<A.SceneDetail['near']>;
  }
  return {
    scope: scopeInfo(c), rule: c.vq.k, cust: c.custOK, total_scenes: c.scenes.list.length,
    scene: { id: s.id, n: s.n, name: s.name, eps: s.eps.length, leads: new Set(s.eps.map((e) => e.lead)).size, hours: s.hours, work: top('work_kind'), workspace: top('workspace'), place: `${s.lead.l1} › ${s.lead.l2} › ${s.lead.l3}` },
    near, page_total: s.eps.length,
    rows: page(s.eps, pg).map((e) => { const t = keptTargets(e, c.stats, c.g); return { ...epRow(c, e), batches_up_to: t.length ? Math.max(...t) : null }; }),
  };
}

export function episodesView(c: Ctx, q: string, pg: number): A.Episodes {
  const all = c.R.all;
  const hay = c.once('hay', () => all.map((e) => [e.id, e.lead, e.uuid, e.card.work_kind, e.card.workspace, e.l1, e.l2, e.l3, e.skill, e.job, e.diff, e.op, e.task].join(' ').toLowerCase())) as string[];
  const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = terms.length ? all.filter((_, i) => terms.every((t) => hay[i].includes(t))) : all;
  return {
    total: all.length, match: rows.length, hours: rows.reduce((a, e) => a + e.dur, 0) / 3600,
    rows: page(rows, pg).map((e) => { const s = c.scenes.byId.get(c.g.scene(e)); return { ...epRow(c, e), scene: s ? { id: s.id, n: s.n, size: s.eps.length } : null }; }),
  };
}

export async function episodeView(c: Ctx, id: string): Promise<A.EpisodeDetail> {
  const e = c.R.byId.get(id);
  if (!e) throw new HttpError(404, 'No such episode.');
  const d = (await episodeDetail(c.R.slug, id)) as any;
  const s = c.scenes.byId.get(c.g.scene(e)), prId = c.g.pr(e), pr = prId ? c.R.byId.get(prId) : null, prs = pr ? c.scenes.byId.get(c.g.scene(pr)) : null;
  const ticked = PARAMS.map((_, i) => i).filter((i) => c.vq.mask & (1 << i));
  const car = c.ledger.carried[e.lead];
  const card = d?.card || {};
  return {
    ep: epRow(c, e),
    things: Object.fromEntries(PARAMS.map((p) => [p, Array.isArray(card[p]) ? card[p].join(', ') : card[p] || ''])),
    descr: d?.descr || '', biz: d?.biz || '', source: d?.source || '', task: e.task, fmoment: e.fmoment,
    quality: { blur: e.q.blur, dark: e.q.dark, bright: e.q.bright, dropped: e.q.dropped },
    carried: car ? { from: car.from, via: car.via } : null,
    scene: s ? { id: s.id, n: s.n, name: s.name, eps: s.eps.length } : null,
    repeat_of: pr && prs ? { ep: epRow(c, pr), scene_n: prs.n } : null,
    batches: menuRows(c.stats).map((r) => ({ target: r.target, kept: inBatch(e, r, c.g) })),
    ticked: ticked.length,
    lookalikes: (d?.la || []).filter((x: any) => c.R.byId.has(x.id)).map((x: any) => {
      const o = c.R.byId.get(x.id)!, grouped = c.g.scene(o) === c.g.scene(e);
      const p = c.vq.mask === 63 ? x.prk[c.vq.k - 1] : pRepeat(ticked.map((i) => 1 - x.same[i]), c.vq.k);
      return {
        ep: epRow(c, o), grouped, p, differ: ticked.filter((i) => x.same[i] < 0.5).length, note: closeNote(grouped, p),
        chips: PARAMS.map((pp, i) => ({ label: PARAM_LABEL[pp], state: !(c.vq.mask & (1 << i)) ? 'off' as const : x.same[i] >= 0.5 ? 'same' as const : 'diff' as const, sure: Math.round(100 * x.same[i]) })),
      };
    }),
  };
}

export function qualityView(c: Ctx, f: string, pg: number): A.Quality {
  const all = c.R.all, FLAGS = ['blurry', 'dark', 'overexposed', 'dropped frames'];
  const flagged = all.filter((e) => e.q.flags.length);
  const rows = (f ? flagged.filter((e) => e.q.flags.includes(f)) : flagged).slice().sort((a, b) => b.q.flags.length - a.q.flags.length || b.dur - a.dur);
  const shown = page(rows, pg);
  return {
    total: all.length, flagged: flagged.length, counts: FLAGS.map((k) => ({ flag: k, n: flagged.filter((e) => e.q.flags.includes(k)).length })),
    rows: shown.map((e) => epRow(c, e)), match: rows.length, detail: Object.fromEntries(shown.map((e: Episode) => [e.id, { blur: e.q.blur, dropped: e.q.dropped }])),
  };
}

export { scorecard };
