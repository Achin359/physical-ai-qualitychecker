import { json, route } from '@/lib/api';
import { q } from '@/lib/db';
import { hostInfo, hostIsOn } from '@/lib/host';
import { estimateHours } from '@/lib/pipeline/mock';

type Ctx = { params: Promise<{ bucket: string }> };

export const GET = route<Ctx>('admin', async (_req, _u, { params }) => {
  const { bucket } = await params;
  if (!(await hostIsOn())) return json({ state: 'host_off', error: 'Reading a bucket needs the scoring host. Start it first.', host: await hostInfo() }, 409);
  const rows = await q<{ prefix: string; videos: number; layout: string }>('select prefix, videos, layout from mock_folders where bucket = $1 order by prefix', [bucket]);
  const used: Record<string, string[]> = {};
  for (const s of await q<{ name: string; sources: { bucket: string; prefixes: string[] }[] }>('select name, sources from submissions'))
    for (const src of s.sources) for (const p of src.prefixes) (used[`${src.bucket}/${p}`] ||= []).push(s.name);
  return json({ state: rows.length ? 'ok' : 'error', error: rows.length ? undefined : `No video folders in ${bucket}.`, folders: rows.map((r) => ({ ...r, hours_est: estimateHours(r.videos) })), used });
});
