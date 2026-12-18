// What every page of a submission is computed from. The report (episodes, scenes per rule, rule stats) is loaded
// once per published version and kept in memory; the view context (pool, scope, rule, grouping, scenes) is built
// per request from the query and cached for a short while, so clicking around does not recompute everything.
import { getLedger } from './ledger';
import { cfgFor, modelRev } from './model';
import { buildReport, comboFor } from './report';
import { comboGrouping, groupScenes, removalSeq, ruleGrouping, type Combo, type Grouping } from './scoring/core';
import { ALL_MASK, type BuyerConfig, type Episode, type LeadStatus, type RuleStats } from './scoring/types';
import { one } from './db';

export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }

type Loaded = {
  key: string; slug: string; name: string; version: number; built_at: string; cfg: BuyerConfig;
  rules: Record<string, RuleStats>; versions: any[]; dataset: Record<string, number>;
  all: Episode[]; byId: Map<string, Episode>;
};

const REPORTS = new Map<string, Loaded>();

export async function loadReport(slug: string): Promise<Loaded | { ready: false; name: string }> {
  const sub = await one<{ version: number; name: string }>('select version, name from submissions where slug = $1', [slug]);
  if (!sub) throw new HttpError(404, 'No such submission.');
  if (!sub.version) return { ready: false, name: sub.name };
  const key = `${slug}|v${sub.version}|m${await modelRev()}`;
  const hit = REPORTS.get(slug);
  if (hit && hit.key === key) return hit;
  const r = await buildReport(slug);
  if (!r || !r.ready) return { ready: false, name: sub.name };
  const all = r.episodes as unknown as Episode[];
  const L: Loaded = {
    key, slug, name: r.name, version: r.version, built_at: r.built_at, cfg: await cfgFor(r.config), rules: r.rules, versions: r.versions,
    dataset: r.dataset as Record<string, number>, all, byId: new Map(all.map((e) => [e.id, e])),
  };
  REPORTS.set(slug, L);
  return L;
}

export async function mustReport(slug: string) {
  const r = await loadReport(slug);
  if (!('all' in r)) throw new HttpError(409, 'The first run has not published a report yet.');
  return r;
}

export type ViewQuery = { k: number; mask: number; scope: boolean };
export function viewQuery(u: URLSearchParams, def = 3): ViewQuery {
  const mask = Number(u.get('mask') ?? ALL_MASK), n = [0, 1, 2, 3, 4, 5].filter((i) => mask & (1 << i)).length;
  const k = Number(u.get('k') ?? def);
  if (!(mask >= 1 && mask <= ALL_MASK)) throw new HttpError(400, 'mask must be 1 to 63');
  if (!(k >= 1 && k <= 6)) throw new HttpError(400, 'k must be 1 to 6');
  return { k: Math.min(k, n), mask, scope: u.get('scope') === 'sel' };
}

export type Ctx = Awaited<ReturnType<typeof buildCtx>>;
const CTX = new Map<string, Ctx>();

export async function ctxFor(slug: string, vq: ViewQuery) {
  const R = await mustReport(slug);
  const ledger = await getLedger(slug);
  const lrev = `${ledger.submissions.map((s) => s.n).join('.')}|${ledger.selection?.at || ''}`;
  const key = `${R.key}|${vq.k}|${vq.mask}|${vq.scope}|${lrev}`;
  const hit = CTX.get(key);
  if (hit) { hit.ledger = ledger; return hit; }
  const c = await buildCtx(R, ledger, vq);
  CTX.set(key, c);
  if (CTX.size > 40) CTX.delete(CTX.keys().next().value!);
  return c;
}

async function buildCtx(R: Loaded, ledger: Awaited<ReturnType<typeof getLedger>>, vq: ViewQuery) {
  const { all, cfg } = R;
  const leadStatus = (l: string): LeadStatus => { const d = ledger.decisions[l]; return d ? d.status : ledger.carried[l] ? 'hold' : 'new'; };
  // the pool: everything not yet submitted (only once a submission is recorded)
  let pool: Set<string> | null = null;
  if (ledger.submissions.length) { const s = new Set(all.filter((e) => leadStatus(e.lead) !== 'submitted').map((e) => e.id)); if (s.size < all.length) pool = s; }
  const base = pool ? all.filter((e) => pool!.has(e.id)) : all;
  // the shared selection: what was saved, else the whole pool
  const saved = ledger.selection?.ids?.filter((i) => R.byId.has(i) && (!pool || pool.has(i)));
  const sel = new Set(saved?.length ? saved : base.map((e) => e.id));
  const scoped = vq.scope && !!ledger.selection;
  const eps = scoped ? all.filter((e) => sel.has(e.id)) : base;
  let combo: Combo | null = null;
  if (vq.mask !== ALL_MASK) combo = (await comboFor(R.slug, vq.mask, vq.k)) as Combo;
  const g: Grouping = combo ? comboGrouping(combo) : ruleGrouping(vq.k);
  const gBuyer = ruleGrouping(cfg.rule);
  const stats: RuleStats = combo ? combo.stats : R.rules[String(vq.k)];
  const scenes = groupScenes(eps, g);
  const memo = new Map<string, unknown>();
  const once = <T>(k: string, f: () => T): T => { if (!memo.has(k)) memo.set(k, f()); return memo.get(k) as T; };
  return {
    R, cfg, ledger, vq, leadStatus, pool, base, sel, scoped, eps, g, gBuyer, stats, scenes, custOK: vq.mask === ALL_MASK,
    hours: eps.reduce((a, e) => a + e.dur, 0) / 3600,
    seq: () => once('seq', () => removalSeq(eps, g)),
    once,
  };
}

// one line for the banners every page shows
export function scopeInfo(c: Ctx) {
  const S = c.ledger.summary;
  return {
    scoped: c.scoped, pool: !!c.pool,
    leads: new Set(c.eps.map((e) => e.lead)).size, episodes: c.eps.length, hours: c.hours,
    pool_leads: S.pool, pool_hours: S.pool_hours, hold: S.hold, new: S.new, submitted: S.submitted,
  };
}
