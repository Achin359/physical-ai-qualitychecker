import { bad, body, json, route } from '@/lib/api';
import { saveSelection } from '@/lib/ledger';

type Ctx = { params: Promise<{ slug: string }> };
export const POST = route<Ctx>('planner', async (req, user, { params }) => {
  const { ids, from } = await body<{ ids?: string[]; from?: string }>(req);
  if (!Array.isArray(ids)) return bad('ids must be a list');
  return json(await saveSelection((await params).slug, ids.map(String), String(from || 'select'), user.name));
}, 'save selection');
