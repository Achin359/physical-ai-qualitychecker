import { json, route } from '@/lib/api';
import { hostInfo } from '@/lib/host';

export const GET = route('viewer', async () => json({ host: await hostInfo() }));
