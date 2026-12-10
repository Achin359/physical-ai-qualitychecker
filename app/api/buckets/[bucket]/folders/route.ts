import { json, route } from '@/lib/api';
import { q } from '@/lib/db';
import { hostInfo, hostIsOn } from '@/lib/host';
import { getAdapter } from '@/lib/pipeline/adapter';
import type { FolderInfo } from '@/lib/pipeline/types';

type Ctx = { params: Promise<{ bucket: string }> };

export const GET = route<Ctx>('admin', async (_req, _u, { params }) => {
  const { bucket } = await params;
  if (!(await hostIsOn())) return json({ state: 'host_off', error: 'Reading a bucket needs the scoring host. Start it first.', host: await hostInfo() }, 409);
  let rows: FolderInfo[];
  try { rows = await (await getAdapter()).listFolders(bucket); }
  catch (e) { return json({ state: 'error', error: `Could not read ${bucket}: ${(e as Error).message}`, folders: [], used: {} }, 502); }
  const used: Record<string, string[]> = {};
  for (const s of await q<{ name: string; sources: { bucket: string; prefixes: string[] }[] }>('select name, sources from submissions'))
    for (const src of s.sources) for (const p of src.prefixes) (used[`${src.bucket}/${p}`] ||= []).push(s.name);
  return json({ state: rows.length ? 'ok' : 'error', error: rows.length ? undefined : `No video folders in ${bucket}.`, folders: rows, used });
});
