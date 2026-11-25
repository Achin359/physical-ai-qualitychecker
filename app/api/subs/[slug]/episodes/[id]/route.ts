import { bad, json, route } from '@/lib/api';
import { episodeDetail } from '@/lib/report';

type Ctx = { params: Promise<{ slug: string; id: string }> };
export const GET = route<Ctx>('viewer', async (_r, _u, { params }) => { const { slug, id } = await params; const e = await episodeDetail(slug, decodeURIComponent(id)); return e ? json(e) : bad('No such episode', 404); });
