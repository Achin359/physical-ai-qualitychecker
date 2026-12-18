// API integration tests. Run against a live API service on a seeded test database: `npm run test:api:full` does it all.
// API_BASE = the running server; DATABASE_URL = the same database the server uses.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closePool, one, q } from '../src/db';
import { processRun } from '../src/pipeline/run';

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
  });
  it('rejects a wrong password', async () => {
    const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@example.com', password: 'nope' }) });
    expect(r.status).toBe(401);
  });
  it('enforces the role ladder on writes', async () => {
    expect((await call(`/api/subs/${SLUG}/selection`, { as: 'viewer', body: { op: 'pick', kind: 'clear' } })).status).toBe(403);
    expect((await call(`/api/subs/${SLUG}/submitted`, { as: 'planner', body: { ids: ['x'] } })).status).toBe(403);
    expect((await call('/api/host/start', { as: 'ops', body: {} })).status).toBe(403);
    expect((await call('/api/subs', { as: 'ops', body: { name: 'x', sources: [] } })).status).toBe(403);
  });
});

describe('report views', () => {
  it('serves the basics: rules nest, the active model, what the user may do', async () => {
    const m = (await call(`/api/subs/${SLUG}`, { as: 'viewer' })).data;
    expect(m.ready).toBe(true); expect(m.rules.map((r: any) => r.k)).toEqual([1, 2, 3, 4, 5, 6]);
    for (let k = 1; k < 6; k++) expect(m.rules[k].scenes).toBeLessThanOrEqual(m.rules[k - 1].scenes); // a higher rule never has more scenes
    expect(m.model.name).toBe('Formant v2'); expect(m.can).toEqual({ select: false, ops: false, admin: false });
  });
  it('the overview reads the published score, and every model version scores the same set', async () => {
    // october-batches has nothing submitted, so its pool is the whole set the pipeline scored
    const o = (await call('/api/subs/october-batches/overview', { as: 'viewer' })).data;
    const pub = (await call('/api/subs/october-batches/method', { as: 'viewer' })).data.report_versions[0];
    expect(o.headline.score40).toBeCloseTo(pub.score, 1);
    expect(o.versions.map((v: any) => v.name).sort()).toEqual(['Formant hard-only', 'Formant v1', 'Formant v2', 'Ours v1']);
    const v1 = o.versions.find((v: any) => v.name === 'Formant v1'), ours = o.versions.find((v: any) => v.name === 'Ours v1');
    expect(ours.score).toBeCloseTo(v1.score, 6); // Ours v1 starts as a copy of Formant v1
    expect(o.headline.overall100).toBeGreaterThan(0); expect(o.headline.overall100).toBeLessThanOrEqual(100);
  });
  it('a custom set of things regroups on demand; the rule is held to the number of things counted', async () => {
    const a = await call(`/api/subs/${SLUG}/scenes?mask=7&k=2`, { as: 'viewer' });
    expect(a.status).toBe(200); expect(a.data.rule).toBe(2); expect(a.data.total).toBeGreaterThan(0);
    expect((await call(`/api/subs/${SLUG}/scenes?mask=7&k=6`, { as: 'viewer' })).data.rule).toBe(3);
    expect((await call(`/api/subs/${SLUG}/scenes?mask=99`, { as: 'viewer' })).status).toBe(400);
  });
  it('returns an episode with look-alikes and closest scenes', async () => {
    const id = (await one<{ id: string }>('select id from episodes where slug = $1 limit 1', [SLUG]))!.id;
    const e = await call(`/api/subs/${SLUG}/episodes/${encodeURIComponent(id)}`, { as: 'viewer' });
    expect(e.status).toBe(200); expect(e.data.things.workflow).toBeTruthy(); expect(e.data.lookalikes.length).toBeGreaterThan(0);
    expect(e.data.lookalikes[0].chips).toHaveLength(6);
    const sc = (await one<{ scene: number }>('select scene from scenes where slug = $1 and episode_id = $2 and k = 3', [SLUG, id]))!.scene;
    expect((await call(`/api/subs/${SLUG}/scenes/${sc}?k=3`, { as: 'viewer' })).status).toBe(200);
  });
  it('exports CSVs from the server', async () => {
    const r = await fetch(`${BASE}/api/subs/${SLUG}/export/selection`, { headers: { Cookie: jar.viewer } });
    expect(r.status).toBe(200); expect(r.headers.get('content-type')).toContain('text/csv');
    expect((await r.text()).split('\n')[0]).toMatch(/^lead_id,include/);
  });
});

describe('buyer model versions', () => {
  it('keeps the line and the shares from everyone but admins', async () => {
    const v = (await call(`/api/subs/${SLUG}/method`, { as: 'viewer' })).data;
    expect(v.line).toBeNull(); expect(v.ground_truth.every((g: any) => g.share === null)).toBe(true); expect(v.recorded).toEqual([]);
    const a = (await call(`/api/subs/${SLUG}/method`, { as: 'admin' })).data;
    expect(a.line.a).toBeCloseTo(-3.2114, 3); expect(a.ground_truth).toHaveLength(7);
  });
  it('a new scored card fits a new Ours version; Formant stays in use until an admin switches', async () => {
    const card = { label: 'Batch 7', scored: '2026-12-01', client: 27.5, share: 0.52 };
    expect((await call('/api/model', { as: 'ops', body: { card } })).status).toBe(403);
    expect((await call('/api/model', { as: 'admin', body: { card: { ...card, share: 1.4 } } })).status).toBe(400);
    const pv = await call('/api/model/preview', { as: 'admin', body: { card, slug: SLUG } });
    expect(pv.status).toBe(200); expect(pv.data.score_now).toBeGreaterThan(0);
    const r = await call('/api/model', { as: 'admin', body: { card } });
    expect(r.status).toBe(200); expect(r.data).toEqual({ created: 'Ours v2', active: 'Formant v2' });
    const vs = (await call('/api/model', { as: 'viewer' })).data.versions;
    const o2 = vs.find((v: any) => v.name === 'Ours v2');
    expect(o2.deliveries).toBe(7); expect(o2.active).toBe(false);
    // switching on Ours moves every submission's score onto it
    const before = (await call(`/api/subs/${SLUG}/overview`, { as: 'viewer' })).data.headline.score40;
    expect((await call('/api/model', { as: 'admin', body: { activate: o2.id } })).status).toBe(200);
    const after = (await call(`/api/subs/${SLUG}/overview`, { as: 'viewer' })).data;
    expect(after.headline.model).toBe('Ours v2'); expect(after.headline.score40).not.toBeCloseTo(before, 3);
    expect((await call('/api/subs/october-batches', { as: 'viewer' })).data.model.name).toBe('Ours v2');
    // with Ours in use, taking the card out fits Ours v3 and it takes over; its line is Ours v1's again
    const back = await call('/api/model', { as: 'admin', body: { remove: 'batch 7' } });
    expect(back.data).toEqual({ created: 'Ours v3', active: 'Ours v3' });
    const ov = (await call(`/api/subs/${SLUG}/overview`, { as: 'viewer' })).data.versions;
    expect(ov.find((v: any) => v.name === 'Ours v3').score).toBeCloseTo(ov.find((v: any) => v.name === 'Ours v1').score, 6);
    expect((await call('/api/model', { as: 'admin', body: { remove: 'nothing by that name' } })).status).toBe(400);
    // a hard-only line cannot score the whole set
    const hard = vs.find((v: any) => v.scope === 'hard');
    expect((await call('/api/model', { as: 'admin', body: { activate: hard.id } })).status).toBe(400);
    const f2 = vs.find((v: any) => v.name === 'Formant v2');
    expect((await call('/api/model', { as: 'admin', body: { activate: f2.id } })).status).toBe(200);
  });
  it('a measured style score replaces the assumed constant, and can be cleared', async () => {
    const r = await call('/api/model', { as: 'admin', body: { style: 31.5, from: 'card of 3 Dec' } });
    expect(r.status).toBe(200); expect(r.data.style).toMatchObject({ ref: 31.5, measured: true, from: 'card of 3 Dec' });
    const sel = (await call(`/api/subs/${SLUG}/select`, { as: 'viewer', body: { filters: {}, page: 1 } })).data;
    expect(sel.card.style_measured).toBe(true); expect(sel.card.areas.at(-1).v).toBe(31.5);
    expect((await call('/api/model', { as: 'admin', body: { style: 55 } })).status).toBe(400);
    const cleared = await call('/api/model', { as: 'admin', body: { style: null } });
    expect(cleared.data.style).toEqual({ ref: 27.1 });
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
    const leads = (await q<{ lead: string }>('select distinct lead from episodes where slug = $1 limit 5', [SLUG])).map((r) => r.lead);
    const r = await call(`/api/subs/${SLUG}/selection`, { as: 'planner', body: { op: 'ids', text: [...leads, 'bogus'].join('\n'), mode: 'only' } });
    expect(r.status).toBe(200);
    const t = (await call(`/api/subs/${SLUG}/select`, { as: 'viewer', body: { filters: {}, page: 1 } })).data.ticked;
    expect(t.leads).toBeLessThanOrEqual(5); expect(t.leads).toBeGreaterThan(0); expect(t.saved.by).toBe('Planner');
    await call(`/api/subs/${SLUG}/selection`, { as: 'planner', body: { op: 'pick', kind: 'everything' } });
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
    expect((await call(`/api/subs/${c.data.slug}`, { as: 'viewer' })).data.ready).toBe(false);
    await drain();
    const rep = (await call(`/api/subs/${c.data.slug}`, { as: 'viewer' })).data;
    expect(rep.ready).toBe(true); expect(rep.dataset.episodes).toBe(300);
  });
  it('counts each distinct file once across submissions', async () => {
    const u = (await call('/api/usage', { as: 'viewer' })).data;
    const distinct = (await one<{ h: number }>('select sum(dur)/3600 h from (select distinct on (uuid) uuid, dur from episodes) t'))!.h;
    expect(u.distinct_hours).toBeCloseTo(distinct, 3);
    const lp = u.submissions[SLUG];
    expect(lp.seen_before_hours).toBeGreaterThan(0); // overlaps the October submission
  });
});
