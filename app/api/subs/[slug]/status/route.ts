import { bad, json, route } from '@/lib/api';
import { statusOf } from '@/lib/status';

type Ctx = { params: Promise<{ slug: string }> };
export const GET = route<Ctx>('viewer', async (_r, _u, { params }) => { const s = await statusOf((await params).slug); return s ? json(s) : bad('No such submission', 404); });
