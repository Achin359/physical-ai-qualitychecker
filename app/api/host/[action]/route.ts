import { bad, body, json, route } from '@/lib/api';
import { q } from '@/lib/db';
import { holdHost, hostInfo, startHost, stopHost } from '@/lib/host';

type Ctx = { params: Promise<{ action: string }> };

// start (optionally queueing an update for a submission), hold for N hours, stop. Admin only: the host costs money.
export const POST = route<Ctx>('admin', async (req, user, { params }) => {
  const { action } = await params;
  const b = await body<{ slug?: string; check?: boolean; hours?: number }>(req);
  if (action === 'start') {
    const r = await startHost(user.email);
    if (!r.ok) return json({ error: r.error, host: await hostInfo() }, 409);
    if (b.slug && !b.check) {
      const busy = await q("select 1 from runs where slug = $1 and state in ('queued','running')", [b.slug]);
      if (!busy.length) await q("insert into runs (slug, kind, state, started_by) values ($1, 'update', 'queued', $2)", [b.slug, user.email]);
    }
    return json({ host: await hostInfo() });
  }
  if (action === 'hold') { await holdHost(Number(b.hours || 4)); return json({ host: await hostInfo() }); }
  if (action === 'stop') { const r = await stopHost(`turned off by ${user.email}`); return r.ok ? json({ host: await hostInfo() }) : json({ error: r.error, host: await hostInfo() }, 409); }
  return bad('Unknown host action', 404);
}, 'host');
