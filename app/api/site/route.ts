import { json, route } from '@/lib/api';

export const GET = route('viewer', async () => json({
  site: process.env.SITE || 'awign', name: process.env.SITE_NAME || 'Score Calculator', noun: 'submission', nouns: 'submissions', readonly: false,
}));
