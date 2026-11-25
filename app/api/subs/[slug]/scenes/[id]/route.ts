import { json, route } from '@/lib/api';
import { nearScenes } from '@/lib/report';

type Ctx = { params: Promise<{ slug: string; id: string }> };
export const GET = route<Ctx>('viewer', async (req, _u, { params }) => {
  const { slug, id } = await params, k = Number(new URL(req.url).searchParams.get('k') || 3);
  return json({ near: await nearScenes(slug, Number(id), k) });
});
