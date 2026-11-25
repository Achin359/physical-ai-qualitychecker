import { json, route } from '@/lib/api';

export const GET = route('viewer', async () => json({
  site: process.env.SITE || 'awign', name: process.env.SITE_NAME || 'Dataset reports', noun: 'submission', nouns: 'submissions', readonly: false,
}));
