import { bad, json, route } from '@/lib/api';
import { comboFor } from '@/lib/report';

type Ctx = { params: Promise<{ slug: string }> };
export const GET = route<Ctx>('viewer', async (req, _u, { params }) => {
  const u = new URL(req.url), mask = Number(u.searchParams.get('mask')), k = Number(u.searchParams.get('k'));
  const n = [0, 1, 2, 3, 4, 5].filter((i) => mask & (1 << i)).length;
  if (!(mask >= 1 && mask <= 63) || !(k >= 1 && k <= n)) return bad('mask 1..63 and k 1..(things ticked)');
  return json(await comboFor((await params).slug, mask, k));
});
