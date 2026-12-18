// Helpers every page view uses: episode rows, scene status, filters.
import { hash01 } from '../../../shared/format';
import type { EpRow, LeadStatus } from '../../../shared/api';
import type { Ctx } from '../state';
import { diffOf, sceneStatus, tkey, type EpStatus } from '../scoring/core';
import type { Episode } from '../scoring/types';

export const epName = (e: Episode) => { const t = e.card.work_kind || e.l3 || 'Episode'; return t[0].toUpperCase() + t.slice(1); };

export function statusTip(c: Ctx, lead: string, st: LeadStatus) {
  const L = c.ledger, car = L.carried[lead], n = L.decisions[lead]?.n, sub = L.submissions.find((s) => s.n === n);
  return st === 'submitted' ? `Submitted in ${sub?.name || 'a submission'}` : st === 'hold' ? (car ? `Evaluated before, in ${car.from}` : 'Evaluated, not submitted yet') : 'New since the last submission';
}

export function epRow(c: Ctx, e: Episode): EpRow {
  const st = c.leadStatus(e.lead);
  return {
    id: e.id, lead: e.lead, uuid: e.uuid, dur: e.dur, name: epName(e), ws: e.card.workspace || '', wk: e.card.work_kind || '',
    l1: e.l1, l2: e.l2, l3: e.l3, skill: e.skill, job: e.job, diff: e.diff, fdiff: e.fdiff, op: e.op, flags: e.q?.flags || [],
    status: st, status_tip: statusTip(c, e.lead, st), seen_before: !!c.ledger.carried[e.lead],
    tile: [Math.floor(hash01(e.card.workspace || e.l3) * 360), Math.floor(hash01(e.card.work_kind || e.l2) * 360)],
  };
}

export const page = <T>(rows: T[], p: number, n = 100) => rows.slice((Math.max(1, p) - 1) * n, Math.max(1, p) * n);

// scene status of every pool episode at the buyer's rule (whole pool, not the scope)
export const buyerStatus = (c: Ctx) => c.once('bstatus', () => sceneStatus(c.base, c.gBuyer)) as Map<string, EpStatus>;

export type Lead = { lead: string; eps: Episode[]; e: Episode; dur: number };
export const leadsOf = (c: Ctx) => c.once('leads', () => {
  const m = new Map<string, Lead>();
  for (const e of c.R.all) { let r = m.get(e.lead); if (!r) m.set(e.lead, (r = { lead: e.lead, eps: [], e, dur: 0 })); r.eps.push(e); r.dur += e.dur; }
  m.forEach((r) => { r.eps.sort((a, b) => b.dur - a.dur); r.e = r.eps[0]; });
  return m;
}) as Map<string, Lead>;

// every name a lead goes by -> lead id (lead ids, episode ids and uuids, and the old ids of carried leads)
export const idIndex = (c: Ctx) => c.once('ids', () => {
  const X = new Map<string, string>();
  for (const e of c.R.all) [e.lead, `lead_id_${e.lead}`, e.id, e.uuid, `episode_uuid_${e.uuid}`].forEach((k) => k && X.set(k.toLowerCase(), e.lead));
  Object.entries(c.ledger.carried).forEach(([l, car]) => car.old.forEach((o) => X.set(o.toLowerCase(), l)));
  return X;
}) as Map<string, string>;

export function resolve(c: Ctx, tokens: string[]) {
  const X = idIndex(c), L = leadsOf(c), ok: string[] = [], bad: string[] = [], leads = new Set<string>();
  tokens.map((t) => t.trim().replace(/^"|"$/g, '')).filter(Boolean).forEach((t) => {
    const l = X.get(t.toLowerCase()) || X.get(t.toLowerCase().replace(/\//g, '__'));
    if (!l) bad.push(t); else if (!leads.has(l)) { leads.add(l); L.get(l)!.eps.forEach((e) => ok.push(e.id)); }
  });
  return { ok, bad, leads: [...leads] };
}

export const known = (v: unknown) => v != null && v !== '' && String(v).toLowerCase() !== 'unknown';
export { diffOf, tkey };
