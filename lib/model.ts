// The buyer model: the fitted line, the scored deliveries it rests on, and the style input. One current copy lives in
// `settings` (new submissions start from it); changing it rewrites those fields in every submission's config and bumps
// model_rev so browsers reload the report.
import { DEFAULT_BUYER_CONFIG } from './config';
import { one, q, tx } from './db';
import { refit } from './scoring/core';
import { DEFAULT_FORMULAS, type BuyerConfig } from './scoring/types';

export async function currentBuyerConfig(): Promise<BuyerConfig> {
  const row = await one<{ value: BuyerConfig }>("select value from settings where key = 'buyer_config'");
  return row?.value || DEFAULT_BUYER_CONFIG;
}

export const modelSummary = (cfg: BuyerConfig) => ({
  line: cfg.line, scale: cfg.scale, rule: cfg.rule, fit_max_err: cfg.fit_max_err, loo_max_err: cfg.loo_max_err,
  ground_truth: cfg.ground_truth, style: cfg.formulas.style, model_rev: cfg.model_rev || 0,
});

export type ModelChange =
  | { card: { label: string; scored: string; client: number; share: number } }
  | { remove: string }
  | { style: number | null; from?: string };

export class ModelError extends Error { status = 400; }

export async function changeModel(change: ModelChange, by: string) {
  const cur = await currentBuyerConfig();
  let next: BuyerConfig = cur;
  if ('card' in change) {
    const c = change.card, label = String(c.label || '').trim().slice(0, 60), scored = String(c.scored || '').slice(0, 10);
    if (!label) throw new ModelError('Name the delivery.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(scored)) throw new ModelError('Give the date it was scored as YYYY-MM-DD.');
    if (!(Number.isFinite(c.client) && c.client >= 0 && c.client <= cur.scale)) throw new ModelError(`The buyer's score must be between 0 and ${cur.scale}.`);
    if (!(Number.isFinite(c.share) && c.share > 0 && c.share <= 1)) throw new ModelError('The hours-kept share must be between 0 and 1.');
    const gt = [...cur.ground_truth.filter((g) => g.label.toLowerCase() !== label.toLowerCase()), { label, scored, client: +c.client, share: +(+c.share).toFixed(4) }]
      .sort((a, b) => (a.scored < b.scored ? -1 : a.scored > b.scored ? 1 : 0));
    const r = refit(cur, gt);
    if (!r.ok) throw new ModelError(r.why!);
    next = r.cfg;
  } else if ('remove' in change) {
    const gt = cur.ground_truth.filter((g) => g.label.toLowerCase() !== String(change.remove).toLowerCase());
    if (gt.length === cur.ground_truth.length) throw new ModelError('No scored delivery with that name.');
    const r = refit(cur, gt);
    if (!r.ok) throw new ModelError(r.why!);
    next = r.cfg;
  } else if ('style' in change) {
    if (change.style == null) next = { ...cur, formulas: { ...cur.formulas, style: { ref: DEFAULT_FORMULAS.style.ref } } };
    else {
      if (!(Number.isFinite(change.style) && change.style >= 0 && change.style <= 40)) throw new ModelError('Style quality is scored out of 40.');
      next = { ...cur, formulas: { ...cur.formulas, style: { ref: +(+change.style).toFixed(1), measured: true, from: String(change.from || '').trim().slice(0, 60) || undefined } } };
    }
  } else throw new ModelError('Nothing to change.');
  next = { ...next, model_rev: (cur.model_rev || 0) + 1 };

  await tx(async (c) => {
    await c.query("insert into settings (key, value, updated_by) values ('buyer_config', $1, $2) on conflict (key) do update set value = $1, updated_by = $2, updated_at = now()", [next, by]);
    // every submission keeps its own targets and caps; the line, its evidence and the style input are shared
    const subs = (await c.query<{ slug: string; config: BuyerConfig }>('select slug, config from submissions for update')).rows;
    for (const s of subs) {
      const cfg: BuyerConfig = {
        ...s.config, line: next.line, fit_max_err: next.fit_max_err, loo_max_err: next.loo_max_err, ground_truth: next.ground_truth,
        formulas: { ...s.config.formulas, style: next.formulas.style }, model_rev: next.model_rev,
      };
      await c.query('update submissions set config = $2 where slug = $1', [s.slug, cfg]);
    }
  });
  return { before: modelSummary(cur), after: modelSummary(next), submissions: (await q('select 1 from submissions')).length };
}
