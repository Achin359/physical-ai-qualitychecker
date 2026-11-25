import { body, json, route } from '@/lib/api';
import { queueRescore, splitIds } from '@/lib/ledger';

type Ctx = { params: Promise<{ slug: string }> };
export const POST = route<Ctx>('ops', async (req, user, { params }) => {
  const { ids } = await body<{ ids?: string[] | string }>(req);
  return json(await queueRescore((await params).slug, splitIds(ids || []), user.name));
}, 'rescore');
