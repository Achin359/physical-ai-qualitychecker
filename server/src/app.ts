// The API. Every route checks the session and role here; the web app is only a client of it.
//   viewer  : read every page          planner : change the shared selection
//   ops     : record submissions, rescore, mappings, check for / run updates
//   admin   : create submissions, run the scoring host, change the buyer model
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type * as A from '../../shared/api';
import { atLeast, COOKIE, login, signSession, verifySession, type Role, type Session } from './auth';
import { one, q } from './db';
import { holdHost, hostInfo, hostIsOn, startHost, stopHost } from './host';
import { queueRescore, recordSubmission, splitIds, undoSubmission, uploadMapping } from './ledger';
import { activeVersion, baseConfig, changeModel, listVersions, ModelError, previewCard, versionSummary, type ModelChange } from './model';
import { getAdapter } from './pipeline/adapter';
import { pendingFor } from './pipeline/run';
import { usage } from './report';
import { ctxFor, HttpError, loadReport, viewQuery } from './state';
import { statusOf } from './status';
import { categories, episodesView, episodeView, overview, planView, qualityView, sceneView, scenesView } from './views/report';
import { exportCSV, leadsView, methodView, selectionOp, selectView, toCSV } from './views/work';
import type { FolderInfo } from './pipeline/types';
import { keptShare } from './scoring/core';

type Env = { Variables: { user: Session } };
export const app = new Hono<Env>();

const json = (c: Context, data: unknown, status = 200) => { c.header('Cache-Control', 'no-store'); return c.json(data as object, status as 200); };
const body = async <T>(c: Context): Promise<T> => { try { return (await c.req.json()) as T; } catch { return {} as T; } };
const audit = (u: Session, action: string, path: string) => q('insert into events (user_email, event, props) values ($1,$2,$3)', [u.email, 'audit', { action, path }]).catch(() => {});

app.onError((e, c) => {
  const status = e instanceof HttpError || e instanceof ModelError ? (e as { status: number }).status : (e as { status?: number }).status || 500;
  if (status >= 500) console.error(e);
  return json(c, { error: e.message || 'Something went wrong' }, status);
});
app.notFound((c) => json(c, { error: 'Not found' }, 404));

// ---------- open ----------
app.get('/api/health', async (c) => { try { await one('select 1'); return json(c, { ok: true }); } catch (e) { return json(c, { ok: false, error: (e as Error).message }, 503); } });

app.post('/api/auth/login', async (c) => {
  const { email, password } = await body<{ email?: string; password?: string }>(c);
  const s = email && password ? await login(email, password) : null;
  if (!s) return json(c, { error: 'Wrong email or password.' }, 401);
  // secure whenever the browser reached us over https (directly or through a proxy)
  const https = (c.req.header('x-forwarded-proto') || new URL(c.req.url).protocol.replace(':', '')).split(',')[0].trim() === 'https';
  setCookie(c, COOKIE, await signSession(s), { httpOnly: true, sameSite: 'Lax', secure: https, path: '/', maxAge: 7 * 86400 });
  return json(c, { user: s });
});
app.post('/api/auth/logout', (c) => { deleteCookie(c, COOKIE, { path: '/' }); return json(c, { ok: true }); });

// ---------- everything else needs a session ----------
app.use('/api/*', async (c, next) => {
  const u = await verifySession(getCookie(c, COOKIE));
  if (!u) return json(c, { error: 'Sign in first.' }, 401);
  c.set('user', u);
  await next();
});
const need = (min: Role) => async (c: Context<Env>, next: () => Promise<void>) => {
  const u = c.get('user');
  if (!atLeast(u.role, min)) return json(c, { error: `Needs the ${min} role; you are ${u.role}.` }, 403);
  await next();
};

app.get('/api/auth/me', (c) => json(c, { user: c.get('user') }));
app.post('/api/t', async (c) => {
  const { event, props } = await body<{ event?: string; props?: unknown }>(c);
  if (event) await q('insert into events (user_email, event, props, ua) values ($1,$2,$3,$4)', [c.get('user').email, String(event).slice(0, 80), props ?? {}, c.req.header('user-agent')?.slice(0, 200) ?? null]).catch(() => {});
  return c.body(null, 204);
});
app.get('/api/site', (c) => json(c, { site: process.env.SITE || 'awign', name: process.env.SITE_NAME || 'Score Calculator' }));
app.get('/api/usage', async (c) => json(c, await usage()));

// ---------- scoring host ----------
app.get('/api/host', async (c) => json(c, { host: await hostInfo() }));
app.post('/api/host/:action', need('admin'), async (c) => {
  const u = c.get('user'), action = (c.req.param('action') as string), b = await body<{ slug?: string; check?: boolean; hours?: number }>(c);
  await audit(u, 'host', c.req.path);
  if (action === 'start') {
    const r = await startHost(u.email);
    if (!r.ok) return json(c, { error: r.error, host: await hostInfo() }, 409);
    if (b.slug && !b.check) {
      const busy = await q("select 1 from runs where slug = $1 and state in ('queued','running')", [b.slug]);
      if (!busy.length) await q("insert into runs (slug, kind, state, started_by) values ($1, 'update', 'queued', $2)", [b.slug, u.email]);
    }
    return json(c, { host: await hostInfo() });
  }
  if (action === 'hold') { await holdHost(Number(b.hours || 4)); return json(c, { host: await hostInfo() }); }
  if (action === 'stop') { const r = await stopHost(`turned off by ${u.email}`); return r.ok ? json(c, { host: await hostInfo() }) : json(c, { error: r.error, host: await hostInfo() }, 409); }
  return json(c, { error: 'Unknown host action' }, 404);
});

// ---------- the buyer model ----------
app.get('/api/model', async (c) => { const act = await activeVersion(); return json(c, { active: versionSummary(act, act.id), versions: (await listVersions()).map((v) => versionSummary(v, act.id)) }); });
// {card} adds a scored delivery and fits a new Ours version; {remove: label}; {style: points | null, from?}; {activate: id}
app.post('/api/model', need('admin'), async (c) => { const u = c.get('user'); const r = await changeModel(await body<ModelChange>(c), u.email); await audit(u, 'change buyer model', c.req.path); return json(c, r); });
app.post('/api/model/preview', need('admin'), async (c) => {
  const b = await body<{ card: { label: string; scored: string; client: number; share: number }; slug?: string }>(c);
  let share: number | null = null;
  if (b.slug) { const ctx = await ctxFor(b.slug, viewQuery(new URLSearchParams())); share = keptShare(ctx.eps, ctx.gBuyer).share; }
  return json(c, await previewCard(b.card, share));
});

// ---------- submissions ----------
app.get('/api/subs', async (c) => {
  const subs = await q<Record<string, unknown>>(`
    select s.slug, s.name, s.created_at, s.created_by, s.sources, s.version updates, s.pending,
      r.state, r.stage, r.pct, r.started_by, r.started_at, r.finished_at, r.message,
      v.score, v.snapshot last_update, (select count(*)::int from episodes e where e.slug = s.slug) episodes,
      (select sum(dur)/3600 from episodes e where e.slug = s.slug) hours, (select count(distinct op)::int from episodes e where e.slug = s.slug) operators
    from submissions s
    left join lateral (select * from runs where slug = s.slug order by id desc limit 1) r on true
    left join lateral (select * from versions where slug = s.slug order by number desc limit 1) v on true
    order by s.created_at desc`);
  const used: Record<string, string[]> = {};
  for (const s of subs) for (const src of s.sources as { bucket: string; prefixes: string[] }[]) for (const p of src.prefixes) (used[`${src.bucket}/${p}`] ||= []).push(String(s.name));
  const act = await activeVersion();
  return json(c, { submissions: subs, used_folders: used, host: await hostInfo(), model: act.name });
});

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'submission';
app.post('/api/subs', need('admin'), async (c) => {
  const u = c.get('user'), b = await body<{ name?: string; sources?: { bucket: string; prefixes: string[] }[] }>(c);
  const name = (b.name || '').trim().slice(0, 80);
  if (!name) return json(c, { error: 'Name the submission.' }, 400);
  if (!b.sources?.length || !b.sources.every((s) => /^[A-Za-z0-9._-]{3,63}$/.test(s.bucket) && s.prefixes?.length)) return json(c, { error: 'Pick at least one folder.' }, 400);
  if (!(await hostIsOn())) return json(c, { state: 'host_off', error: 'The scoring host is off. Start it first.', host: await hostInfo() }, 409);
  const adapter = await getAdapter();
  for (const s of b.sources) for (const p of s.prefixes) if (!(await adapter.folderExists(s.bucket, p))) return json(c, { error: `No video folder ${s.bucket}/${p}.` }, 400);
  let slug = slugify(name), i = 2;
  while (await one('select 1 from submissions where slug = $1', [slug])) slug = `${slugify(name)}-${i++}`;
  await q('insert into submissions (slug, name, created_by, sources, config) values ($1,$2,$3,$4,$5)', [slug, name, u.email, JSON.stringify(b.sources), baseConfig()]);
  await q("insert into runs (slug, kind, state, started_by) values ($1, 'update', 'queued', $2)", [slug, u.email]);
  await audit(u, 'create submission', c.req.path);
  return json(c, { slug });
});

app.get('/api/buckets/:bucket/folders', need('admin'), async (c) => {
  const bucket = (c.req.param('bucket') as string);
  if (!(await hostIsOn())) return json(c, { state: 'host_off', error: 'Reading a bucket needs the scoring host. Start it first.', host: await hostInfo() }, 409);
  let rows: FolderInfo[];
  try { rows = await (await getAdapter()).listFolders(bucket); }
  catch (e) { return json(c, { state: 'error', error: `Could not read ${bucket}: ${(e as Error).message}`, folders: [] }, 502); }
  return json(c, { state: rows.length ? 'ok' : 'error', error: rows.length ? undefined : `No video folders in ${bucket}.`, folders: rows });
});

// ---------- one submission ----------
const S = '/api/subs/:slug';
const vqOf = (c: Context) => viewQuery(new URL(c.req.url).searchParams);
const ctxOf = (c: Context) => ctxFor((c.req.param('slug') as string) as string, vqOf(c));
const pg = (c: Context) => Math.max(1, Number(c.req.query('page') || 1) || 1);

app.get(S, async (c) => {
  const slug = (c.req.param('slug') as string), u = c.get('user');
  const r = await loadReport(slug);
  if (!('all' in r)) return json(c, { ready: false, slug, name: r.name } satisfies A.Meta);
  const act = await activeVersion();
  const ds = r.dataset;
  return json(c, {
    ready: true, slug, name: r.name, version: r.version, built_at: r.built_at,
    dataset: { leads: ds.leads, episodes: ds.episodes, hours: ds.hours, operators: ds.operators },
    rule_default: r.cfg.rule, rules: Object.values(r.rules).map((x) => ({ k: x.k, score: x.score, scenes: x.scenes })).sort((a, b) => a.k - b.k),
    model: versionSummary(act, act.id), user: u, can: { select: atLeast(u.role, 'planner'), ops: atLeast(u.role, 'ops'), admin: u.role === 'admin' },
  } satisfies A.Meta);
});
app.get(`${S}/status`, async (c) => { const s = await statusOf((c.req.param('slug') as string)); return s ? json(c, s) : json(c, { error: 'No such submission' }, 404); });
app.get(`${S}/overview`, async (c) => json(c, await overview(await ctxOf(c))));
app.get(`${S}/plan`, async (c) => json(c, planView(await ctxOf(c), c.req.query('t') ? Number(c.req.query('t')) : null, pg(c))));
app.get(`${S}/categories`, async (c) => json(c, categories(await ctxOf(c), c.req.query('dim') || 'l1', pg(c))));
app.get(`${S}/scenes`, async (c) => json(c, scenesView(await ctxOf(c), pg(c))));
app.get(`${S}/scenes/:id`, async (c) => json(c, await sceneView(await ctxOf(c), Number((c.req.param('id') as string)), pg(c))));
app.get(`${S}/episodes`, async (c) => json(c, episodesView(await ctxOf(c), c.req.query('q') || '', pg(c))));
app.get(`${S}/episodes/:id`, async (c) => json(c, await episodeView(await ctxOf(c), decodeURIComponent((c.req.param('id') as string)))));
app.get(`${S}/quality`, async (c) => json(c, qualityView(await ctxOf(c), c.req.query('f') || '', pg(c))));
app.get(`${S}/leads`, async (c) => json(c, leadsView(await ctxOf(c), c.get('user'))));
app.get(`${S}/method`, async (c) => json(c, await methodView(await ctxOf(c), c.get('user'))));
app.post(`${S}/select`, async (c) => { const b = await body<{ filters: A.SelectFilters; page?: number }>(c); return json(c, selectView(await ctxOf(c), b.filters || ({} as A.SelectFilters), Math.max(1, Number(b.page) || 1), c.get('user'))); });
app.post(`${S}/selection`, need('planner'), async (c) => {
  const u = c.get('user'), op = await body<A.SelectionOp>(c);
  const r = await selectionOp(await ctxOf(c), op, u);
  if (op.op !== 'upload' || (op as { apply?: boolean }).apply) await audit(u, 'change selection', c.req.path);
  return json(c, r);
});
app.get(`${S}/export/:kind`, async (c) => {
  const { name, rows } = exportCSV(await ctxOf(c), (c.req.param('kind') as string), new URL(c.req.url).searchParams);
  return c.body(toCSV(rows), 200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name.replace(/[^\w.-]/g, '_')}"`, 'Cache-Control': 'no-store' });
});

app.post(`${S}/update`, need('ops'), async (c) => {
  const slug = (c.req.param('slug') as string), u = c.get('user');
  if (!(await one('select 1 from submissions where slug = $1', [slug]))) return json(c, { error: 'No such submission' }, 404);
  const { check } = await body<{ check?: boolean }>(c);
  if (!(await hostIsOn())) return json(c, { state: 'host_off', error: 'The scoring host is off.', host: await hostInfo() }, 409);
  if (check) { await pendingFor(slug); return json(c, await statusOf(slug)); }
  const busy = await q("select 1 from runs where slug = $1 and state in ('queued','running')", [slug]);
  if (!busy.length) await q("insert into runs (slug, kind, state, started_by) values ($1, 'update', 'queued', $2)", [slug, u.email]);
  await audit(u, 'update', c.req.path);
  return json(c, await statusOf(slug));
});
app.post(`${S}/submitted`, need('ops'), async (c) => {
  const slug = (c.req.param('slug') as string), u = c.get('user'), b = await body<{ ids?: string[] | string; name?: string; undo?: number }>(c);
  await audit(u, 'record submission', c.req.path);
  if (b.undo) return json(c, await undoSubmission(slug, Number(b.undo)));
  return json(c, await recordSubmission(slug, splitIds(b.ids || []), String(b.name || '').trim(), u.name));
});
app.post(`${S}/rescore`, need('ops'), async (c) => { const { ids } = await body<{ ids?: string[] | string }>(c); return json(c, await queueRescore((c.req.param('slug') as string), splitIds(ids || []), c.get('user').name)); });
app.post(`${S}/mapping`, need('ops'), async (c) => {
  const { rows } = await body<{ rows?: { old: string; lead: string; uuid?: string }[] }>(c);
  if (!Array.isArray(rows)) return json(c, { error: 'rows must be a list' }, 400);
  return json(c, await uploadMapping((c.req.param('slug') as string), rows));
});
