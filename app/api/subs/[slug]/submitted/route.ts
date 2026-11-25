import { body, json, route } from '@/lib/api';
import { recordSubmission, splitIds, undoSubmission } from '@/lib/ledger';

type Ctx = { params: Promise<{ slug: string }> };
export const POST = route<Ctx>('ops', async (req, user, { params }) => {
  const { slug } = await params;
  const b = await body<{ ids?: string[] | string; name?: string; undo?: number }>(req);
  if (b.undo) return json(await undoSubmission(slug, Number(b.undo)));
  return json(await recordSubmission(slug, splitIds(b.ids || []), String(b.name || '').trim(), user.name));
}, 'record submission');
