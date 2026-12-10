// API integration tests. Run against a live server on a seeded test database: `npm run test:api:full` does it all.
// API_BASE = the running server; DATABASE_URL = the same database the server uses.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closePool, one, q } from '../lib/db';
import { processRun } from '../lib/pipeline/run';
import { buyerScore, keptShare, ruleGrouping, scorecard } from '../lib/scoring/core';

const BASE = process.env.API_BASE || 'http://127.0.0.1:3100';
const SLUG = 'lead-pool';
const jar: Record<string, string> = {};

async function call(path: string, opts: { as?: string; method?: string; body?: unknown } = {}) {
  const r = await fetch(BASE + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.as ? { Cookie: jar[opts.as] } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined, redirect: 'manual',
  });
  const text = await r.text(); let data: any = null; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data, headers: r.headers };
}
async function loginAs(role: string) {
  const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@example.com`, password: `${role}123` }) });
  expect(r.status).toBe(200);
  jar[role] = (r.headers.get('set-cookie') || '').split(';')[0];
}
const drain = async () => { for (const r of await q<{ id: number }>("select id from runs where state = 'queued' order by id")) await processRun(r.id, 0); };

beforeAll(async () => { for (const r of ['viewer', 'planner', 'ops', 'admin']) await loginAs(r); });
afterAll(closePool);

describe('auth and roles', () => {
  it('health is open; everything else needs a session', async () => {
    expect((await call('/api/health')).status).toBe(200);
    expect((await call('/api/subs')).status).toBe(401);
    expect((await call(`/s/${SLUG}`)).status).toBe(307); // pages redirect to /login
  });
  it('rejects a wrong password', async () => {
    const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@example.com', password: 'nope' }) });
    expect(r.status).toBe(401);
  });
  it('enforces the role ladder on writes', async () => {
    expect((await call(`/api/subs/${SLUG}/selection`, { as: 'viewer', body: { ids: [] } })).status).toBe(403);
    expect((await call(`/api/subs/${SLUG}/submitted`, { as: 'planner', body: { ids: ['x'] } })).status).toBe(403);
    expect((await call('/api/host/start', { as: 'ops', body: {} })).status).toBe(403);
    expect((await call('/api/subs', { as: 'ops', body: { name: 'x', sources: [] } })).status).toBe(403);
  });
});

describe('report', () => {
  it('serves the episodes, rules and config, with an ETag per version', async () => {
    const r = await call(`/api/subs/${SLUG}/report`, { as: 'viewer' });
    expect(r.status).toBe(200);
    expect(r.data.episodes.length).toBe(r.data.dataset.episodes);
    expect(Object.keys(r.data.rules)).toEqual(['1', '2', '3', '4', '5', '6']);
    const etag = r.headers.get('etag')!;
    const again = await fetch(`${BASE}/api/subs/${SLUG}/report`, { headers: { Cookie: jar.viewer, 'If-None-Match': etag } });
    expect(again.status).toBe(304);
  });
  it('the browser formulas reproduce the score the pipeline published', async () => {
    const r = (await call(`/api/subs/${SLUG}/report`, { as: 'viewer' })).data;
    const v = r.versions.at(-1);
    const share = keptShare(r.episodes, ruleGrouping(r.config.rule)).share;
    expect(buyerScore(r.config, share)).toBeCloseTo(v.score, 1);
    const card = scorecard(r.config, r.episodes, ruleGrouping(r.config.rule))!;
    expect(card.total).toBeGreaterThan(0); expect(card.total).toBeLessThanOrEqual(100);
  });
  it('scenes nest: a higher rule never has more scenes', async () => {
    const r = (await call(`/api/subs/${SLUG}/report`, { as: 'viewer' })).data;
    for (let k = 2; k <= 6; k++) expect(r.rules[k].scenes).toBeLessThanOrEqual(r.rules[k - 1].scenes);
  });
  it('groups a custom set of things on demand', async () => {
    const c = await call(`/api/subs/${SLUG}/combo?mask=7&k=2`, { as: 'viewer' });
    expect(c.status).toBe(200); expect(c.data.scene.length).toBeGreaterThan(0); expect(c.data.stats.k).toBe(2);
    expect((await call(`/api/subs/${SLUG}/combo?mask=7&k=4`, { as: 'viewer' })).status).toBe(400); // k > things ticked
  });
  it('returns an episode with look-alikes and closest scenes', async () => {
    const id = (await one<{ id: string }>('select id from episodes where slug = $1 limit 1', [SLUG]))!.id;
    const e = await call(`/api/subs/${SLUG}/episodes/${encodeURIComponent(id)}`, { as: 'viewer' });
    expect(e.status).toBe(200); expect(e.data.card.workflow).toBeTruthy(); expect(e.data.la.length).toBeGreaterThan(0);
    expect(e.data.la[0].prk).toHaveLength(6);
    const sc = (await one<{ scene: number }>('select scene from scenes where slug = $1 and episode_id = $2 and k = 3', [SLUG, id]))!.scene;
    expect((await call(`/api/subs/${SLUG}/scenes/${sc}?k=3`, { as: 'viewer' })).status).toBe(200);
  });
});

describe('buyer model', () => {
  it('only an admin can change it; a new scored card re-fits the line for every submission and busts the report cache', async () => {
    const before = (await call('/api/model', { as: 'viewer' })).data;
    expect(before.line.a).toBeCloseTo(-15.4309, 3); expect(before.ground_truth).toHaveLength(6);
    const card = { label: 'Batch 7', scored: '2026-12-01', client: 27.5, share: 0.52 };
    expect((await call('/api/model', { as: 'ops', body: { card } })).status).toBe(403);
    expect((await call('/api/model', { as: 'admin', body: { card: { ...card, share: 1.4 } } })).status).toBe(400);
    const etag0 = (await call(`/api/subs/${SLUG}/report`, { as: 'viewer' })).headers.get('etag');
    const r = await call('/api/model', { as: 'admin', body: { card } });
    expect(r.status).toBe(200); expect(r.data.after.ground_truth).toHaveLength(7); expect(r.data.after.line.b).not.toBeCloseTo(before.line.b, 3);
    for (const slug of [SLUG, 'october-batches']) {
      const rep = await call(`/api/subs/${slug}/report`, { as: 'viewer' });
      expect(rep.data.config.line).toEqual(r.data.after.line); expect(rep.data.config.targets.l1).toBeTruthy();
      if (slug === SLUG) expect(rep.headers.get('etag')).not.toBe(etag0);
    }
    // taking the card out again gives the original line back
    const back = await call('/api/model', { as: 'admin', body: { remove: 'batch 7' } });
    expect(back.status).toBe(200); expect(back.data.after.line).toEqual(before.line); expect(back.data.after.ground_truth).toHaveLength(6);
    expect((await call('/api/model', { as: 'admin', body: { remove: 'nothing by that name' } })).status).toBe(400);
  });
  it('a measured style score replaces the assumed constant, and can be cleared', async () => {
    const r = await call('/api/model', { as: 'admin', body: { style: 31.5, from: 'card of 3 Dec' } });
    expect(r.status).toBe(200); expect(r.data.after.style).toMatchObject({ ref: 31.5, measured: true, from: 'card of 3 Dec' });
    const rep = (await call(`/api/subs/${SLUG}/report`, { as: 'viewer' })).data;
    const card = scorecard(rep.config, rep.episodes, ruleGrouping(rep.config.rule))!;
    expect(card.style_measured).toBe(true); expect(card.areas.at(-1)!.v).toBe(31.5);
    expect((await call('/api/model', { as: 'admin', body: { style: 55 } })).status).toBe(400);
    const cleared = await call('/api/model', { as: 'admin', body: { style: null } });
    expect(cleared.data.after.style).toEqual({ ref: 27.1 });
  });
});

describe('leads ledger', () => {
  it('records a submission: listed leads submitted, every other on hold, unknown ids reported', async () => {
    const leads = (await q<{ lead: string }>("select distinct lead from episodes where slug = $1 and lead not in (select lead from lead_decisions where slug = $1 and status = 's') limit 20", [SLUG])).map((r) => r.lead);
    const before = (await call(`/api/subs/${SLUG}/leads`, { as: 'viewer' })).data.summary;
    const r = await call(`/api/subs/${SLUG}/submitted`, { as: 'ops', body: { ids: [...leads, 'not-a-lead'], name: 'Test submission' } });
    expect(r.status).toBe(200); expect(r.data.matched).toBe(20); expect(r.data.unknown_n).toBe(1);
    const after = (await call(`/api/subs/${SLUG}/leads`, { as: 'viewer' })).data.summary;
    expect(after.submitted).toBe(before.submitted + 20); expect(after.pool).toBe(before.pool - 20); expect(after.new).toBe(0);
    // undo puts them back
    const undo = await call(`/api/subs/${SLUG}/submitted`, { as: 'ops', body: { undo: r.data.n } });
    expect(undo.status).toBe(200);
    expect((await call(`/api/subs/${SLUG}/leads`, { as: 'viewer' })).data.summary.submitted).toBe(before.submitted);
  });
  it('accepts episode ids and uuids as lead names', async () => {
    const e = (await one<{ uuid: string; lead: string }>('select uuid, lead from episodes where slug = $1 order by id desc limit 1', [SLUG]))!;
    const r = await call(`/api/subs/${SLUG}/rescore`, { as: 'ops', body: { ids: `episode_uuid_${e.uuid}` } });
    expect(r.data.queued).toBe(1);
    expect((await call(`/api/subs/${SLUG}/leads`, { as: 'viewer' })).data.rescore).toContain(e.lead);
  });
  it('shares the selection with everyone, dropping unknown ids', async () => {
    const ids = (await q<{ id: string }>('select id from episodes where slug = $1 limit 5', [SLUG])).map((r) => r.id);
    const r = await call(`/api/subs/${SLUG}/selection`, { as: 'planner', body: { ids: [...ids, 'bogus'], from: 'plan 25' } });
    expect(r.status).toBe(200); expect(r.data.selection.ids).toHaveLength(5);
    const l = (await call(`/api/subs/${SLUG}/leads`, { as: 'viewer' })).data;
    expect(l.selection.from).toBe('plan 25'); expect(l.selection.by).toBe('Planner');
  });
});

describe('host and the update cycle', () => {
  it('new video in the bucket: check finds it, an update publishes a new version', async () => {
    await q("update host set state = 'on', last_busy = now() where id = 1");
    const v0 = (await one<{ version: number }>('select version from submissions where slug = $1', [SLUG]))!.version;
    await q("update mock_folders set videos = videos + 40 where bucket = 'awign-ots' and prefix = 'batch-nov-10'");
    const chk = await call(`/api/subs/${SLUG}/update`, { as: 'ops', body: { check: true } });
    expect(chk.status).toBe(200); expect(chk.data.pending.new).toBe(40);
    const up = await call(`/api/subs/${SLUG}/update`, { as: 'ops', body: {} });
    expect(up.data.state).toBe('queued');
    await drain();
    const st = (await call(`/api/subs/${SLUG}/status`, { as: 'viewer' })).data;
    expect(st.state).toBe('done'); expect(st.version.number).toBe(v0 + 1);
    expect((await call(`/api/subs/${SLUG}/leads`, { as: 'viewer' })).data.rescore).toHaveLength(0); // the queue was consumed
    // the re-read lead's episodes were updated in place: still counted in the version they first arrived in
    const redone = await q<{ added_version: number }>("select e.added_version from episodes e join lead_changes c on c.slug = e.slug and c.lead = e.lead where e.slug = $1 and c.kind = 'rescore' and c.version = $2", [SLUG, v0 + 1]);
    expect(redone.length).toBeGreaterThan(0); expect(redone.every((r) => r.added_version <= v0)).toBe(true);
  });
  it('updates are refused while the host is off; an admin can start it', async () => {
    await q("update host set state = 'off' where id = 1");
    const r = await call(`/api/subs/${SLUG}/update`, { as: 'ops', body: {} });
    expect(r.status).toBe(409); expect(r.data.state).toBe('host_off');
    const s = await call('/api/host/start', { as: 'admin', body: {} });
    expect(s.status).toBe(200); expect(s.data.host.state).toBe('starting');
  });
  it('an admin creates a submission from folders; its first run publishes a report', async () => {
    await q("update host set state = 'on', last_busy = now() where id = 1");
    const list = await call('/api/buckets/awign-pilot/folders', { as: 'admin' });
    expect(list.data.folders[0].prefix).toBe('pilot');
    const c = await call('/api/subs', { as: 'admin', body: { name: 'Pilot test', sources: [{ bucket: 'awign-pilot', prefixes: ['pilot'] }] } });
    expect(c.status).toBe(200);
    expect((await call(`/api/subs/${c.data.slug}/report`, { as: 'viewer' })).data.ready).toBe(false);
    await drain();
    const rep = (await call(`/api/subs/${c.data.slug}/report`, { as: 'viewer' })).data;
    expect(rep.ready).toBe(true); expect(rep.episodes.length).toBe(300);
  });
  it('counts each distinct file once across submissions', async () => {
    const u = (await call('/api/usage', { as: 'viewer' })).data;
    const distinct = (await one<{ h: number }>('select sum(dur)/3600 h from (select distinct on (uuid) uuid, dur from episodes) t'))!.h;
    expect(u.distinct_hours).toBeCloseTo(distinct, 3);
    const lp = u.submissions[SLUG];
    expect(lp.seen_before_hours).toBeGreaterThan(0); // overlaps the October submission
  });
});
