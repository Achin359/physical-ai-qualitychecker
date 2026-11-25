import { json, route } from '@/lib/api';
import { usage } from '@/lib/report';

export const GET = route('viewer', async () => json(await usage()));
