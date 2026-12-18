// The buyer model. Every version of the visual-diversity line is kept in model_versions (Formant v1, Formant v2,
// Formant hard-only, Ours v1, v2, ...); one is active and every submission is scored with it. Submissions keep their
// own targets and caps in submissions.config; the line, its evidence and the style input come from here.
import { DEFAULT_BUYER_CONFIG } from './config';
import { one, q, tx } from './db';
import { buyerScore, fitLine, refit } from './scoring/core';
import { DEFAULT_FORMULAS, type BuyerConfig } from './scoring/types';

export type GroundTruth = BuyerConfig['ground_truth'];
export type ModelVersion = {
  id: number; family: 'formant' | 'ours'; name: string; scope: 'all' | 'hard'; rule: number;
  line: { a: number; b: number }; fit_max_err: number; loo_max_err: number; ground_truth: GroundTruth;
  note: string; created_at: string; created_by: string;
};
export type Style = { ref: number; measured?: boolean; from?: string };

export class ModelError extends Error { status = 400; }

export const listVersions = () => q<ModelVersion>('select * from model_versions order by family desc, id');

export async function activeVersion(): Promise<ModelVersion> {
  const row = await one<ModelVersion>("select v.* from model_versions v join settings s on s.key = 'active_model' and (s.value #>> '{}')::int = v.id");
  if (row) return row;
  const first = await one<ModelVersion>("select * from model_versions where scope = 'all' order by id limit 1");
  if (first) return first;
  // no migration yet (tests on a bare config): the built-in line
  const d = DEFAULT_BUYER_CONFIG;
  return { id: 0, family: 'ours', name: 'Built-in', scope: 'all', rule: d.rule, line: d.line, fit_max_err: d.fit_max_err, loo_max_err: d.loo_max_err, ground_truth: d.ground_truth, note: '', created_at: '', created_by: 'system' };
}

export async function currentStyle(): Promise<Style> {
  return (await one<{ value: Style }>("select value from settings where key = 'style'"))?.value || { ref: DEFAULT_FORMULAS.style.ref };
}

// a submission's config with the active line and style; `rev` changes whenever either does (cache key)
export async function modelRev() {
  const r = await one<{ rev: string }>("select coalesce(string_agg(key || ':' || extract(epoch from updated_at)::text, ','), '') rev from settings where key in ('active_model', 'style')");
  return r?.rev || '0';
}

export function withVersion(base: BuyerConfig, v: ModelVersion, style: Style): BuyerConfig {
  return {
    ...base, rule: v.rule, line: v.line, fit_max_err: v.fit_max_err, loo_max_err: v.loo_max_err, ground_truth: v.ground_truth,
    formulas: { ...(base.formulas || DEFAULT_FORMULAS), style },
  };
}

export async function cfgFor(base: BuyerConfig): Promise<BuyerConfig> {
  return withVersion(base, await activeVersion(), await currentStyle());
}

// new submissions start from the built-in targets and caps
export const baseConfig = (): BuyerConfig => DEFAULT_BUYER_CONFIG;

export const versionSummary = (v: ModelVersion, active: number) => ({
  id: v.id, name: v.name, family: v.family, scope: v.scope, active: v.id === active, note: v.note, created_at: v.created_at, created_by: v.created_by,
  deliveries: v.ground_truth.length, fit_max_err: v.fit_max_err, loo_max_err: v.loo_max_err,
});

export async function setActive(id: number, by: string) {
  const v = await one<ModelVersion>('select * from model_versions where id = $1', [id]);
  if (!v) throw new ModelError('No such model version.');
  if (v.scope !== 'all') throw new ModelError(`${v.name} is meant for the hard part of a set only; pick a version that scores the whole delivery.`);
  await q("insert into settings (key, value, updated_by) values ('active_model', $1, $2) on conflict (key) do update set value = $1, updated_by = $2, updated_at = now()", [JSON.stringify(id), by]);
  return v;
}

export type ModelChange =
  | { card: { label: string; scored: string; client: number; share: number } }
  | { remove: string }
  | { style: number | null; from?: string }
  | { activate: number };

function checkCard(c: { label: string; scored: string; client: number; share: number }, scale: number) {
  const label = String(c.label || '').trim().slice(0, 60), scored = String(c.scored || '').slice(0, 10);
  if (!label) throw new ModelError('Name the delivery.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(scored)) throw new ModelError('Give the date it was scored as YYYY-MM-DD.');
  if (!(Number.isFinite(c.client) && c.client >= 0 && c.client <= scale)) throw new ModelError(`The buyer's score must be between 0 and ${scale}.`);
  if (!(Number.isFinite(c.share) && c.share > 0 && c.share <= 1)) throw new ModelError('The hours-kept share must be between 0 and 1.');
  return { label, scored, client: +c.client, share: +(+c.share).toFixed(4) };
}

const latestOurs = () => one<ModelVersion>("select * from model_versions where family = 'ours' order by id desc limit 1");

// the points of the newest Ours version with one card added (or replaced) or removed
type Card = { label: string; scored: string; client: number; share: number };
async function oursWith(change: { card?: Card; remove?: string }) {
  const base = (await latestOurs()) || (await activeVersion());
  let gt = base.ground_truth;
  if (change.card) { const c = checkCard(change.card, 40); gt = [...gt.filter((g) => g.label.toLowerCase() !== c.label.toLowerCase()), c].sort((a, b) => (a.scored < b.scored ? -1 : a.scored > b.scored ? 1 : 0)); }
  if (change.remove != null) {
    const next = gt.filter((g) => g.label.toLowerCase() !== String(change.remove).toLowerCase());
    if (next.length === gt.length) throw new ModelError('No scored delivery with that name.');
    gt = next;
  }
  const r = refit({ ...DEFAULT_BUYER_CONFIG, line: base.line, ground_truth: base.ground_truth }, gt);
  if (!r.ok) throw new ModelError(r.why!);
  return { base, gt, cfg: r.cfg };
}

// what a re-fit would give, without saving it; `share` is the set's current hours-kept share to show the effect
export async function previewCard(card: Card, share: number | null) {
  const { cfg } = await oursWith({ card });
  const act = await activeVersion();
  return {
    line: cfg.line, fit_max_err: cfg.fit_max_err, loo_max_err: cfg.loo_max_err,
    score_now: share == null ? null : Math.max(0, buyerScore({ ...cfg, scale: 40 }, share)),
    score_active: share == null ? null : Math.max(0, buyerScore({ ...DEFAULT_BUYER_CONFIG, line: act.line }, share)),
  };
}

export async function changeModel(change: ModelChange, by: string) {
  if ('activate' in change) { const v = await setActive(Number(change.activate), by); return { activated: v.name }; }
  if ('style' in change) {
    let style: Style;
    if (change.style == null) style = { ref: DEFAULT_FORMULAS.style.ref };
    else {
      if (!(Number.isFinite(change.style) && change.style >= 0 && change.style <= 40)) throw new ModelError('Style quality is scored out of 40.');
      style = { ref: +(+change.style).toFixed(1), measured: true, from: String(change.from || '').trim().slice(0, 60) || undefined };
    }
    await q("insert into settings (key, value, updated_by) values ('style', $1, $2) on conflict (key) do update set value = $1, updated_by = $2, updated_at = now()", [style, by]);
    return { style };
  }
  if (!('card' in change) && !('remove' in change)) throw new ModelError('Nothing to change.');
  const { base, gt, cfg } = await oursWith('card' in change ? { card: change.card } : { remove: (change as { remove: string }).remove });
  const n = ((await one<{ n: number }>("select count(*)::int n from model_versions where family = 'ours'"))?.n || 0) + 1;
  const name = `Ours v${n}`;
  const what = 'card' in change ? `added ${change.card.label}` : `removed ${(change as { remove: string }).remove}`;
  return tx(async (c) => {
    const row = (await c.query<ModelVersion>(
      `insert into model_versions (family, name, scope, rule, line, fit_max_err, loo_max_err, ground_truth, note, created_by)
       values ('ours', $1, 'all', $2, $3, $4, $5, $6, $7, $8) returning *`,
      [name, base.rule, cfg.line, cfg.fit_max_err, cfg.loo_max_err, JSON.stringify(gt), `Re-fitted from ${base.name}: ${what}. ${gt.length} scored deliveries.`, by])).rows[0];
    // a re-fit of the line in use moves everyone onto it; otherwise it waits to be switched on
    const act = await activeVersion();
    if (act.family === 'ours') await c.query("update settings set value = $1, updated_by = $2, updated_at = now() where key = 'active_model'", [JSON.stringify(row.id), by]);
    return { created: row.name, active: act.family === 'ours' ? row.name : act.name };
  });
}

export { fitLine };
