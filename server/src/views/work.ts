// Select (tick leads, quick picks, the full scorecard), Leads, Method and CSV exports.
import type * as A from '../../../shared/api';
import type { Session } from '../auth';
import { atLeast } from '../auth';
import { saveSelection } from '../ledger';
import { activeVersion, currentStyle, listVersions, versionSummary } from '../model';
import { bestHours, buyerScore, diffBar, HARD_BY, keptShare, plan, scorecard, withinCaps, type Scorecard } from '../scoring/core';
import type { Episode } from '../scoring/types';
import { HttpError, scopeInfo, type Ctx } from '../state';
import { buyerStatus, diffOf, epRow, known, leadsOf, page, resolve, tkey, type Lead } from './common';
import { fmtH, num, plural } from '../../../shared/format';

const card = (s: Scorecard | null): A.Card | null => s && { n: s.n, hours: s.hours, share: s.share, scenes: s.scenes, areas: s.areas, total: s.total, total_ex_style: s.total_ex_style, style_measured: s.style_measured, easy: s.easy, med: s.med, hard: s.hard, rep: s.rep };

const selLeads = (c: Ctx) => { const s = new Set<string>(); c.sel.forEach((id) => { const e = c.R.byId.get(id); if (e) s.add(e.lead); }); return s; };

// leads that match the Select filters
export function matchLeads(c: Ctx, f: A.SelectFilters): Lead[] {
  const status = buyerStatus(c), ticked = selLeads(c), term = (f.q || '').trim().toLowerCase(), out: Lead[] = [];
  leadsOf(c).forEach((r) => {
    const st = c.leadStatus(r.lead);
    if (!f.ls && st === 'submitted') return;
    if (f.ls && f.ls !== 'all' && f.ls !== 'carried' && st !== f.ls) return;
    if (f.ls === 'carried' && !c.ledger.carried[r.lead]) return;
    const any = (fn: (e: Episode) => boolean) => r.eps.some(fn);
    if (f.l1 && !any((e) => tkey(e.l1) === f.l1)) return; if (f.l2 && !any((e) => tkey(e.l2) === f.l2)) return;
    if (f.skill && !any((e) => tkey(e.skill) === f.skill)) return; if (f.diff && !any((e) => tkey(diffOf(e)) === f.diff)) return;
    if (f.mdiff && !any((e) => tkey(e.diff) === f.mdiff)) return; if (f.op && r.e.op !== f.op) return;
    if (f.size && (status.get(r.e.id)?.size || 1) < +f.size) return;
    if (f.st === 'longest' && !any((e) => !!status.get(e.id)?.longest)) return;
    if (f.st === 'repeat' && any((e) => !!status.get(e.id)?.longest)) return;
    if (f.st === 'ticked' && !ticked.has(r.lead)) return; if (f.st === 'unticked' && ticked.has(r.lead)) return;
    if (term && !r.lead.toLowerCase().includes(term) && !any((e) => [e.id, e.uuid, e.l1, e.l2, e.l3, e.skill, e.job, e.op, e.card.work_kind, e.card.workspace].join(' ').toLowerCase().includes(term))) return;
    out.push(r);
  });
  return out.sort((a, b) => (status.get(b.e.id)?.size || 0) - (status.get(a.e.id)?.size || 0) || (status.get(a.e.id)?.scene || 0) - (status.get(b.e.id)?.scene || 0) || b.dur - a.dur);
}

export function selectView(c: Ctx, f: A.SelectFilters, pg: number, user: Session): A.Select {
  const { cfg, R, base } = c, status = buyerStatus(c), ticked = selLeads(c);
  const shown = matchLeads(c, f);
  const opts = (get: (e: Episode) => string | null): [string, string, number][] => { const m = new Map<string, [string, number]>(); R.all.forEach((e) => { const v = get(e); if (known(v)) { const k = tkey(v); m.set(k, [String(v), (m.get(k)?.[1] || 0) + 1]); } }); return [...m.entries()].sort((a, b) => b[1][1] - a[1][1]).map(([k, [v, n]]) => [k, v, n]); };
  const selEps = R.all.filter((e) => c.sel.has(e.id));
  const sc = scorecard(cfg, selEps, c.gBuyer), full = c.once('fullcard', () => scorecard(cfg, base, c.gBuyer)) as Scorecard | null;
  const whole = selEps.length === base.length && base.every((e) => c.sel.has(e.id));
  const S = c.ledger.summary, bar = diffBar(cfg);
  return {
    scope: scopeInfo(c), cust: c.custOK, can_edit: atLeast(user.role, 'planner'),
    rows: page(shown, pg).map((r) => { const s = status.get(r.e.id); return { lead: r.lead, ticked: ticked.has(r.lead), first: epRow(c, r.e), episodes: r.eps.length, dur: r.dur, scene: s ? { id: s.scene, n: s.sceneN, size: s.size, longest: s.longest, only: s.only } : null }; }),
    match: shown.length, page: pg,
    options: { l1: opts((e) => e.l1), l2: opts((e) => e.l2), skill: opts((e) => e.skill), diff: opts(diffOf), mdiff: opts((e) => e.diff) },
    status_counts: { pool: S.pool, new: S.new, hold: S.hold, carried: S.carried, submitted: S.submitted },
    ticked: { leads: ticked.size, episodes: c.sel.size, hours: selEps.reduce((a, e) => a + e.dur, 0) / 3600, whole, saved: c.ledger.selection ? { by: c.ledger.selection.by, at: c.ledger.selection.at, from: c.ledger.selection.from } : null },
    card: card(sc), full: card(full), style_ref: cfg.formulas.style.ref,
    caps: Object.entries(cfg.caps.next_delivery.l1 || {}).map(([label, cap]) => ({ label, cap, share: sc ? (100 * (selEps.filter((e) => tkey(e.l1) === tkey(label)).length)) / Math.max(1, sc.n) : 0 })),
    bar, scale_total: cfg.formulas.total,
  };
}

function parseCSV(text: string) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { mode: 'ids' as const, yes: [] as string[], no: [] as string[] };
  const hdr = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, '').toLowerCase());
  const ic = hdr.findIndex((h) => ['include', 'ticked', 'selected', 'keep', 'submit'].includes(h));
  const idc = Math.max(0, hdr.findIndex((h) => ['lead_id', 'lead', 'episode', 'id', 'episode_id'].includes(h)));
  const hasHdr = hdr.some((h) => ['lead_id', 'lead', 'episode', 'id', 'episode_id', 'include'].includes(h));
  if (ic < 0) return { mode: 'ids' as const, yes: lines.slice(hasHdr ? 1 : 0).map((l) => (l.split(',')[idc] || '').trim().replace(/^"|"$/g, '')), no: [] };
  const yes: string[] = [], no: string[] = [];
  lines.slice(1).forEach((l) => { const x = l.split(','); const v = (x[ic] || '').trim().replace(/^"|"$/g, '').toLowerCase(); (['yes', 'y', 'true', '1', 'include', 'keep'].includes(v) ? yes : no).push((x[idc] || '').trim()); });
  return { mode: 'column' as const, yes, no };
}

// change the shared selection; returns a sentence for the page
export async function selectionOp(c: Ctx, op: A.SelectionOp, user: Session): Promise<A.SelectionResult> {
  const L = leadsOf(c), status = buyerStatus(c), base = c.base;
  let next: Set<string> | null = null, from = 'select', msg = '';
  const all = (leads: Iterable<string>) => { const s: string[] = []; for (const l of leads) L.get(l)?.eps.forEach((e) => s.push(e.id)); return s; };
  switch (op.op) {
    case 'tick': { next = new Set(c.sel); all(op.leads).forEach((i) => (op.on ? next!.add(i) : next!.delete(i))); break; }
    case 'match': {
      const ids = all(matchLeads(c, op.filters).map((r) => r.lead));
      next = op.mode === 'only' ? new Set(ids) : new Set(c.sel); if (op.mode === 'add') ids.forEach((i) => next!.add(i)); if (op.mode === 'remove') ids.forEach((i) => next!.delete(i));
      msg = `${plural(new Set(ids.map((i) => c.R.byId.get(i)!.lead)).size, 'lead')} ${op.mode === 'remove' ? 'unticked' : 'ticked'}.`; break;
    }
    case 'pick': {
      from = { everything: 'everything', longest: 'longest per scene', caps: 'within caps', clear: 'select' }[op.kind];
      if (op.kind === 'everything') next = new Set(base.map((e) => e.id));
      else if (op.kind === 'clear') next = new Set();
      else if (op.kind === 'longest') { const keep = new Set(base.filter((e) => status.get(e.id)?.longest).map((e) => e.lead)); next = new Set(base.filter((e) => keep.has(e.lead)).map((e) => e.id)); }
      else next = withinCaps(c.cfg, base, status);
      break;
    }
    case 'best': {
      const shown = matchLeads(c, op.filters), ids = new Set(shown.map((r) => r.lead));
      const h = Number(op.hours) || 0;
      if (op.hard) {
        const hardIds = new Set(shown.filter((r) => r.eps.some(HARD_BY[op.by])).map((r) => r.lead)), other = new Set([...ids].filter((i) => !hardIds.has(i)));
        const total = op.pct && op.pct > 0 ? op.hard / (op.pct / 100) : Math.max(h, op.hard);
        const r = bestHours(c.cfg, c.R.all, status, [{ leads: hardIds, hours: op.hard, hard: true }, { leads: other, hours: total, hard: false }], op.obj, op.by);
        next = new Set(r.ids); from = `best ${Math.round(total)} h, ${op.hard} h hard`;
        msg = `${plural(r.leads, 'lead')}, ${fmtH(r.hours)} picked: ${fmtH(r.hard_hours)} of hard work (${Math.round((100 * r.hard_hours) / Math.max(1e-9, r.hours))}% of the pick).`;
      } else {
        if (!(h > 0)) throw new HttpError(400, 'Give the hours to pick.');
        const r = bestHours(c.cfg, c.R.all, status, [{ leads: ids, hours: h, hard: false }], op.obj, op.by);
        next = new Set(r.ids); from = `best ${h} h`;
        msg = `${plural(r.leads, 'lead')}, ${fmtH(r.hours)} picked from ${num(shown.length)} leads: ${fmtH(r.hard_hours)} of hard work.`;
      }
      break;
    }
    case 'plan': {
      if (!c.custOK) throw new HttpError(400, 'Plans use the buyer-matched rule: all six things counted.');
      const p = plan(c.cfg, c.eps, c.g, Number(op.t), c.seq());
      next = new Set(c.eps.filter((e) => !p.removeIds.has(e.id)).map((e) => e.id)); from = `plan ${op.t}`;
      msg = `The plan for ${op.t} / 40 is now the selection: ${plural(new Set([...next].map((i) => c.R.byId.get(i)!.lead)).size, 'lead')} kept.`;
      break;
    }
    case 'ids': {
      const r = resolve(c, String(op.text || '').split(/[\s,;]+/));
      next = op.mode === 'only' ? new Set() : new Set(c.sel); r.ok.forEach((i) => (op.mode === 'remove' ? next!.delete(i) : next!.add(i))); from = 'paste';
      msg = `${plural(r.leads.length, 'lead')} matched${r.bad.length ? `, ${r.bad.length} not in this submission: ${r.bad.slice(0, 3).join(', ')}` : ''}.`;
      break;
    }
    case 'upload': {
      const p = parseCSV(String(op.text || '')), y = resolve(c, p.yes), n = resolve(c, p.no);
      const preview = { mode: p.mode, tick: p.mode === 'ids' ? y.ok.length : y.ok.filter((i) => !c.sel.has(i)).length, untick: p.mode === 'ids' ? 0 : n.ok.filter((i) => c.sel.has(i)).length, unknown: y.bad.length + n.bad.length };
      if (!op.apply) return { msg: '', preview };
      next = p.mode === 'ids' ? new Set(y.ok) : new Set(c.sel); if (p.mode !== 'ids') { y.ok.forEach((i) => next!.add(i)); n.ok.forEach((i) => next!.delete(i)); }
      from = 'upload'; msg = 'The uploaded list is applied.'; break;
    }
    default: throw new HttpError(400, 'Unknown selection change.');
  }
  await saveSelection(c.R.slug, [...next!], from, user.name);
  return { msg };
}

export function leadsView(c: Ctx, user: Session): A.Leads {
  const L = leadsOf(c), led = c.ledger;
  const hoursOf = (ls: string[]) => ls.reduce((a, l) => a + (L.get(l)?.dur || 0), 0) / 3600;
  const carried = Object.entries(led.carried).filter(([l]) => L.has(l));
  const graded = [...L.entries()].filter(([l, r]) => r.e.fdiff && c.leadStatus(l) !== 'submitted');
  const relabel = graded.filter(([, r]) => tkey(r.e.fdiff) === 'hard' && tkey(r.e.diff) !== 'hard');
  const mix = (get: (e: Episode) => string | null) => { const k = { easy: 0, medium: 0, hard: 0 } as Record<string, number>; graded.forEach(([, r]) => { const v = tkey(get(r.e)); if (v in k) k[v]++; }); const n = graded.length || 1; return { easy: k.easy / n, medium: k.medium / n, hard: k.hard / n }; };
  return {
    summary: led.summary,
    submissions: led.submissions.map((s) => ({ n: s.n, name: s.name, at: s.at, by: s.by, leads: s.leads, already: s.already, hours: s.hours, unknown: s.unknown.length, held: s.held })),
    carried: carried.slice(0, 200).map(([l, x]) => ({ lead: l, first: epRow(c, L.get(l)!.e), from: x.from, via: x.via, hours_before: x.hours_before })),
    carried_total: carried.length, carried_hours: hoursOf(carried.map(([l]) => l)),
    difficulty: graded.length ? { graded: graded.length, mine: mix((e) => e.diff), footage: mix((e) => e.fdiff), relabel: relabel.length, relabel_hours: hoursOf(relabel.map(([l]) => l)) } : null,
    changes: led.changes.slice(0, 100).map((x) => ({ lead: x.lead, kind: x.kind, at: x.at, version: x.version })),
    rescore: led.rescore, can_ops: atLeast(user.role, 'ops'),
  };
}

export async function methodView(c: Ctx, user: Session): Promise<A.Method> {
  const { cfg, R, ledger } = c, admin = user.role === 'admin';
  const act = await activeVersion(), style = await currentStyle();
  const recorded = ledger.submissions.map((s) => {
    const list = R.all.filter((e) => { const d = ledger.decisions[e.lead]; return d && d.status === 'submitted' && d.n === s.n; });
    return { n: s.n, name: s.name, episodes: list.length, share: list.length ? keptShare(list, c.gBuyer).share : null };
  }).filter((s) => s.share != null) as A.Method['recorded'];
  return {
    rule: cfg.rule, scale: cfg.scale, total_points: cfg.formulas.total, admin,
    model: versionSummary(act, act.id), versions: (await listVersions()).map((v) => versionSummary(v, act.id)),
    line: admin ? cfg.line : null,
    // the evidence: the buyer's score and our line's reading; the shares only for admins (with them the line can be re-derived)
    ground_truth: cfg.ground_truth.map((g) => { const v = buyerScore(cfg, g.share); return { label: g.label, scored: g.scored, client: g.client, share: admin ? g.share : null, line: v, miss: Math.abs(v - g.client) }; }),
    recorded: admin ? recorded : [], share_now: admin ? keptShare(c.eps, c.gBuyer).share : 0,
    style: { ref: style.ref, measured: !!style.measured, from: style.from },
    report_versions: R.versions.slice().reverse().map((v: any) => ({ number: v.number, snapshot: String(v.snapshot), episodes: v.episodes, hours: v.hours, score: v.score, note: v.note })),
  };
}

// ---------- CSV exports ----------
const cell = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCSV = (rows: unknown[][]) => rows.map((r) => r.map(cell).join(',')).join('\n') + '\n';

export function exportCSV(c: Ctx, kind: string, u: URLSearchParams): { name: string; rows: unknown[][] } {
  const { R, eps, g, scenes } = c, slug = R.slug;
  if (kind === 'batch') {
    const t = u.get('t') === 'all' ? 'all' : Number(u.get('t'));
    const row = c.stats.menu.find((m) => m.target === t);
    if (t !== 'all' && !row) throw new HttpError(400, 'No such batch.');
    const out: unknown[][] = [['lead_id', 'episode_uuid', 'episode_id', 'lead_status', 'hours', 'scene', 'scene_name', 'task_id', 'environment_l1', 'environment_l2', 'environment_l3', 'skill_group', 'job_family', 'difficulty', 'difficulty_buyer_grading', 'operator_id', 'quality_flags', 'probable_repeat_of']];
    eps.filter((e) => t === 'all' || g.rank(e) >= row!.cut).forEach((e) => { const s = scenes.byId.get(g.scene(e))!; out.push([e.lead, e.uuid, e.id, c.leadStatus(e.lead), (e.dur / 3600).toFixed(4), s.n, s.name, e.task, e.l1, e.l2, e.l3, e.skill, e.job, e.diff, e.fdiff || '', e.op, e.q.flags.join('; '), g.pr(e) || '']); });
    return { name: `${slug}_k${g.k}_${t === 'all' ? 'all-episodes' : `score-${t}`}.csv`, rows: out };
  }
  if (kind === 'plan') {
    const t = Number(u.get('t'));
    if (!c.custOK) throw new HttpError(400, 'Plans use the buyer-matched rule.');
    const p = plan(c.cfg, eps, g, t, c.seq());
    const keepOf = new Map(p.leads.flatMap((r) => r.eps).map((x) => [x.e.id, x.keep]));
    const out: unknown[][] = [['action', 'lead_id', 'episode_uuid', 'episode_id', 'hours', 'scene', 'keep_instead', 'lead_status', 'environment_l1', 'environment_l2', 'environment_l3', 'skill_group', 'job_family', 'difficulty', 'operator_id']];
    eps.slice().sort((a, b) => Number(p.removeIds.has(b.id)) - Number(p.removeIds.has(a.id)) || (a.lead < b.lead ? -1 : 1)).forEach((e) => out.push([p.removeIds.has(e.id) ? 'remove' : 'keep', e.lead, e.uuid, e.id, (e.dur / 3600).toFixed(4), scenes.byId.get(g.scene(e))?.n, keepOf.get(e.id)?.id || '', c.leadStatus(e.lead), e.l1, e.l2, e.l3, e.skill, e.job, e.diff, e.op]));
    return { name: `${slug}_v${R.version}_plan-${t}-of-40.csv`, rows: out };
  }
  if (kind === 'selection') {
    const status = buyerStatus(c), ticked = selLeads(c);
    const out: unknown[][] = [['lead_id', 'include', 'status', 'episodes', 'episode_uuids', 'episode_ids', 'minutes', 'environment_l1', 'environment_l2', 'environment_l3', 'skill_group', 'job_family', 'difficulty', 'difficulty_buyer_grading', 'operator', 'scene', 'episodes_in_scene', 'repeat_status']];
    leadsOf(c).forEach((r) => { const s = status.get(r.e.id), st = c.leadStatus(r.lead); out.push([r.lead, ticked.has(r.lead) ? 'yes' : 'no', st, r.eps.length, r.eps.map((e) => e.uuid).join(' '), r.eps.map((e) => e.id).join(' '), (r.dur / 60).toFixed(1), r.e.l1, r.e.l2, r.e.l3, r.e.skill, r.e.job, r.e.diff, r.eps.map((e) => e.fdiff || '').join(' '), r.e.op, s?.sceneN ?? '', s?.size ?? '', st === 'submitted' ? 'submitted' : s?.only ? 'only' : s?.longest ? 'longest' : 'repeat']); });
    return { name: `${slug}_selection.csv`, rows: out };
  }
  if (kind === 'difficulty') {
    const L = leadsOf(c);
    const rel = [...L.values()].filter((r) => r.e.fdiff && c.leadStatus(r.lead) !== 'submitted' && tkey(r.e.fdiff) === 'hard' && tkey(r.e.diff) !== 'hard').sort((a, b) => b.dur - a.dur);
    return { name: `${slug}_difficulty-relabel.csv`, rows: [['lead_id', 'episode_uuids', 'your_difficulty', 'footage_difficulty', 'what_makes_it_hard', 'environment_l1', 'environment_l2', 'skill_group', 'minutes', 'operator'], ...rel.map((r) => [r.lead, r.eps.map((e) => e.uuid).join(' '), r.e.diff, r.e.fdiff, r.e.fmoment, r.e.l1, r.e.l2, r.e.skill, (r.dur / 60).toFixed(1), r.e.op])] };
  }
  if (kind === 'leads') {
    const which = u.get('which') || 'hold', L = leadsOf(c), led = c.ledger;
    if (!['hold', 'submitted', 'new', 'carried'].includes(which)) throw new HttpError(400, 'Unknown list.');
    const ls = which === 'carried' ? Object.keys(led.carried).filter((l) => L.has(l)) : [...L.keys()].filter((l) => c.leadStatus(l) === which);
    return { name: `${slug}_leads-${which}.csv`, rows: [['lead_id', 'status', 'evaluated_before_in', 'matched_by', 'old_episode_ids', 'episodes', 'episode_uuids', 'minutes', 'environment_l1', 'environment_l2', 'environment_l3', 'skill_group', 'job_family', 'difficulty', 'operator'],
      ...ls.map((l) => { const r = L.get(l)!, x = led.carried[l]; return [l, c.leadStatus(l), x?.from || '', x?.via || '', (x?.old || []).join(' '), r.eps.length, r.eps.map((e) => e.uuid).join(' '), (r.dur / 60).toFixed(1), r.e.l1, r.e.l2, r.e.l3, r.e.skill, r.e.job, r.e.diff, r.e.op]; })] };
  }
  throw new HttpError(404, 'Unknown export.');
}
