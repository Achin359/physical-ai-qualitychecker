// Lead decisions per submission: submitted / on hold, history, carried leads, changes, rescore queue, shared selection.
import { one, q, tx } from './db';
import type { Ledger } from './scoring/types';

// every name a lead goes by -> lead id
export async function leadIndex(slug: string) {
  const rows = await q<{ id: string; lead: string; uuid: string }>('select id, lead, uuid from episodes where slug = $1', [slug]);
  const X = new Map<string, string>();
  const add = (k: string | null | undefined, l: string) => { if (k) X.set(k.toLowerCase(), l); };
  for (const r of rows) { add(r.lead, r.lead); add(`lead_id_${r.lead}`, r.lead); add(r.id, r.lead); add(r.uuid, r.lead); add(`episode_uuid_${r.uuid}`, r.lead); }
  for (const c of await q<{ lead: string; old: string[] }>('select lead, old from carried where slug = $1', [slug])) for (const o of c.old || []) add(o, c.lead);
  return X;
}

export function splitIds(text: string | string[]) {
  const arr = Array.isArray(text) ? text : String(text || '').split(/[\s,;]+/);
  return arr.map((t) => String(t).trim().replace(/^"|"$/g, '')).filter(Boolean);
}

export async function resolveLeads(slug: string, tokens: string[]) {
  const X = await leadIndex(slug), leads = new Set<string>(), unknown: string[] = [];
  for (const t of tokens) { const l = X.get(t.toLowerCase()) || X.get(t.toLowerCase().replace(/\//g, '__')); if (l) leads.add(l); else unknown.push(t); }
  return { leads: [...leads], unknown };
}

// decisions are rebuilt from the submission history so that undo is exact
async function rebuildDecisions(slug: string) {
  await tx(async (c) => {
    await c.query('delete from lead_decisions where slug = $1', [slug]);
    const subs = (await c.query<{ n: number; ids: string[] }>(
      'select s.n, l.ids from lead_submissions s join submission_leads l using (slug, n) where s.slug = $1 and not s.undone order by s.n', [slug])).rows;
    const all = (await c.query<{ lead: string }>('select distinct lead from episodes where slug = $1', [slug])).rows.map((r) => r.lead);
    const dec = new Map<string, { s: string; n: number }>();
    for (const s of subs) {
      const sent = new Set(s.ids);
      for (const l of all) {
        const cur = dec.get(l);
        if (sent.has(l)) dec.set(l, { s: 's', n: s.n });
        else if (!cur || cur.s !== 's') dec.set(l, { s: 'h', n: s.n });
      }
    }
    if (dec.size) await c.query('insert into lead_decisions (slug, lead, status, n) select $1, x.l, x.s, x.n from unnest($2::text[], $3::text[], $4::int[]) x(l, s, n)',
      [slug, [...dec.keys()], [...dec.values()].map((d) => d.s), [...dec.values()].map((d) => d.n)]);
  });
}

export async function recordSubmission(slug: string, ids: string[], name: string, by: string) {
  const { leads, unknown } = await resolveLeads(slug, ids);
  if (!leads.length) throw Object.assign(new Error(unknown.length ? `None of the ${unknown.length} ids is a lead of this submission.` : 'No lead ids given.'), { status: 400 });
  const already = (await q<{ lead: string }>("select lead from lead_decisions where slug = $1 and status = 's' and lead = any($2)", [slug, leads])).map((r) => r.lead);
  const fresh = leads.filter((l) => !already.includes(l));
  const n = ((await one<{ n: number }>('select coalesce(max(n), 0) n from lead_submissions where slug = $1', [slug]))!.n || 0) + 1;
  const hours = (await one<{ h: number }>('select coalesce(sum(dur), 0) / 3600 h from episodes where slug = $1 and lead = any($2)', [slug, fresh]))!.h;
  const total = (await one<{ n: string }>("select count(distinct lead) n from episodes where slug = $1 and lead not in (select lead from lead_decisions where slug = $1 and status = 's')", [slug]))!.n;
  await q('insert into lead_submissions (slug, n, name, by, leads, already, hours, unknown, held) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [slug, n, name || `Submission ${new Date().toISOString().slice(0, 10)}`, by, fresh.length, already.length, hours, JSON.stringify(unknown), Math.max(0, +total - fresh.length)]);
  await q('insert into submission_leads (slug, n, ids) values ($1,$2,$3)', [slug, n, JSON.stringify(fresh)]);
  await rebuildDecisions(slug);
  return { n, name, matched: fresh.length, already: already.length, unknown_n: unknown.length, unknown: unknown.slice(0, 50), hold_now: Math.max(0, +total - fresh.length) };
}

export async function undoSubmission(slug: string, n: number) {
  await q('update lead_submissions set undone = true where slug = $1 and n = $2', [slug, n]);
  await rebuildDecisions(slug);
  return { ok: true };
}

export async function queueRescore(slug: string, ids: string[], by: string) {
  const { leads, unknown } = await resolveLeads(slug, ids);
  for (const l of leads) await q('insert into rescore_queue (slug, lead, by) values ($1,$2,$3) on conflict do nothing', [slug, l, by]);
  return { queued: leads.length, unknown_n: unknown.length };
}

export async function uploadMapping(slug: string, rows: { old: string; lead: string; uuid?: string }[]) {
  const leads = new Set((await q<{ lead: string }>('select distinct lead from episodes where slug = $1', [slug])).map((r) => r.lead));
  let mapped = 0; const inSet = new Set<string>();
  for (const r of rows) {
    if (!r.old || !r.lead) continue; mapped++;
    if (!leads.has(r.lead)) continue; inSet.add(r.lead);
    await q(`insert into carried (slug, lead, via, old, from_name) values ($1,$2,'mapping',$3,'an earlier report')
             on conflict (slug, lead) do update set old = (select jsonb_agg(distinct v) from jsonb_array_elements(carried.old || $3) v)`, [slug, r.lead, JSON.stringify([r.old])]);
  }
  return { mapped, in_set: inSet.size };
}

export async function saveSelection(slug: string, ids: string[], from: string, by: string) {
  const known = new Set((await q<{ id: string }>('select id from episodes where slug = $1', [slug])).map((r) => r.id));
  const ok = ids.filter((i) => known.has(i));
  const sel = { ids: ok, from: from || 'select', by, at: new Date().toISOString() };
  await q(`insert into selections (slug, ids, from_src, by, at) values ($1,$2,$3,$4,now())
           on conflict (slug) do update set ids = excluded.ids, from_src = excluded.from_src, by = excluded.by, at = now()`, [slug, JSON.stringify(ok), sel.from, by]);
  return { selection: { ...sel, leads: undefined } };
}

export async function getLedger(slug: string): Promise<Ledger & { summary: Record<string, number> }> {
  const dec = await q<{ lead: string; status: string; n: number }>('select lead, status, n from lead_decisions where slug = $1', [slug]);
  const subs = await q<Ledger['submissions'][number]>("select n, name, at, by, leads, already, hours, unknown, held from lead_submissions where slug = $1 and not undone order by n", [slug]);
  const car = await q<{ lead: string; via: string; old: string[]; from_name: string; hours_before: number | null; sim: number | null; confirmed: boolean | null }>('select * from carried where slug = $1', [slug]);
  const changes = await q<Ledger['changes'][number]>('select lead, old, new, kind, at, version from lead_changes where slug = $1 order by id desc limit 500', [slug]);
  const rescore = (await q<{ lead: string }>('select lead from rescore_queue where slug = $1', [slug])).map((r) => r.lead);
  const sel = await one<{ ids: string[]; from_src: string; by: string; at: string }>('select * from selections where slug = $1', [slug]);
  const decisions: Ledger['decisions'] = Object.fromEntries(dec.map((d) => [d.lead, { status: d.status === 's' ? 'submitted' : 'hold', n: d.n }]));
  const carried: Ledger['carried'] = Object.fromEntries(car.map((c) => [c.lead, { via: c.via, old: c.old || [], from: c.from_name, hours_before: c.hours_before, sim: c.sim, confirmed: c.confirmed }]));
  const leadHours = await q<{ lead: string; h: number }>('select lead, sum(dur)/3600 h from episodes where slug = $1 group by lead', [slug]);
  const summary = { pool: 0, pool_hours: 0, hold: 0, new: 0, submitted: 0, submitted_hours: 0, carried: 0 };
  for (const { lead, h } of leadHours) {
    const st = decisions[lead]?.status ?? (carried[lead] ? 'hold' : 'new');
    if (carried[lead]) summary.carried++;
    if (st === 'submitted') { summary.submitted++; summary.submitted_hours += h; }
    else { summary.pool++; summary.pool_hours += h; if (st === 'hold') summary.hold++; else summary.new++; }
  }
  return { decisions, submissions: subs, carried, changes, rescore, selection: sel ? { ids: sel.ids, from: sel.from_src, by: sel.by, at: sel.at } : null, summary };
}
