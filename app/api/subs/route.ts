import { bad, body, json, route } from '@/lib/api';
import { currentBuyerConfig } from '@/lib/model';
import { one, q } from '@/lib/db';
import { hostInfo, hostIsOn } from '@/lib/host';
import { getAdapter } from '@/lib/pipeline/adapter';

export const GET = route('viewer', async () => {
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
  return json({ submissions: subs, used_folders: used, host: await hostInfo() });
});

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'submission';

export const POST = route('admin', async (req, user) => {
  const b = await body<{ name?: string; sources?: { bucket: string; prefixes: string[] }[] }>(req);
  const name = (b.name || '').trim().slice(0, 80);
  if (!name) return bad('Name the submission.');
  if (!b.sources?.length || !b.sources.every((s) => /^[A-Za-z0-9._-]{3,63}$/.test(s.bucket) && s.prefixes?.length)) return bad('Pick at least one folder.');
  const adapter = await getAdapter();
  for (const s of b.sources) for (const p of s.prefixes) if (!(await adapter.folderExists(s.bucket, p))) return bad(`No video folder ${s.bucket}/${p}.`);
  if (!(await hostIsOn())) return json({ state: 'host_off', error: 'The scoring host is off. Start it first.', host: await hostInfo() }, 409);
  let slug = slugify(name), i = 2;
  while (await one('select 1 from submissions where slug = $1', [slug])) slug = `${slugify(name)}-${i++}`;
  await q('insert into submissions (slug, name, created_by, sources, config) values ($1,$2,$3,$4,$5)', [slug, name, user.email, JSON.stringify(b.sources), await currentBuyerConfig()]);
  await q("insert into runs (slug, kind, state, started_by) values ($1, 'update', 'queued', $2)", [slug, user.email]);
  return json({ slug });
}, 'create submission');
