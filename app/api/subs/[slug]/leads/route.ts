import { json, route } from '@/lib/api';
import { getLedger } from '@/lib/ledger';

type Ctx = { params: Promise<{ slug: string }> };
export const GET = route<Ctx>('viewer', async (_r, _u, { params }) => json(await getLedger((await params).slug)));
