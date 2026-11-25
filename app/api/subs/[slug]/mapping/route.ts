import { bad, body, json, route } from '@/lib/api';
import { uploadMapping } from '@/lib/ledger';

type Ctx = { params: Promise<{ slug: string }> };
export const POST = route<Ctx>('ops', async (req, _u, { params }) => {
  const { rows } = await body<{ rows?: { old: string; lead: string; uuid?: string }[] }>(req);
  if (!Array.isArray(rows)) return bad('rows must be a list');
  return json(await uploadMapping((await params).slug, rows));
}, 'mapping');
