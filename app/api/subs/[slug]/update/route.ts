import { bad, body, json, route } from '@/lib/api';
import { one, q } from '@/lib/db';
import { hostInfo, hostIsOn } from '@/lib/host';
import { pendingFor } from '@/lib/pipeline/run';
import { statusOf } from '@/lib/status';

type Ctx = { params: Promise<{ slug: string }> };

// {check:true} lists the folders and counts what is new; {} queues a pipeline run
export const POST = route<Ctx>('ops', async (req, user, { params }) => {
  const { slug } = await params;
  if (!(await one('select 1 from submissions where slug = $1', [slug]))) return bad('No such submission', 404);
  const { check } = await body<{ check?: boolean }>(req);
  if (!(await hostIsOn())) return json({ state: 'host_off', error: 'The scoring host is off.', host: await hostInfo() }, 409);
  if (check) { await pendingFor(slug); return json(await statusOf(slug)); }
  const busy = await q("select 1 from runs where slug = $1 and state in ('queued','running')", [slug]);
  if (!busy.length) await q("insert into runs (slug, kind, state, started_by) values ($1, 'update', 'queued', $2)", [slug, user.email]);
  return json(await statusOf(slug));
}, 'update');
