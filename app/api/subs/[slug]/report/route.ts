import { bad, route } from '@/lib/api';
import { buildReport } from '@/lib/report';

type Ctx = { params: Promise<{ slug: string }> };

// cached per version and buyer-model revision: the browser keeps it until a new version is published or the line is re-fitted
export const GET = route<Ctx>('viewer', async (req, _u, { params }) => {
  const { slug } = await params;
  const r = await buildReport(slug);
  if (!r) return bad('No such submission', 404);
  const etag = `"${slug}-v${r.version}-m${('config' in r && r.config?.model_rev) || 0}"`;
  if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: { ETag: etag } });
  return new Response(JSON.stringify(r), { headers: { 'Content-Type': 'application/json', ETag: etag, 'Cache-Control': 'private, no-cache' } });
});
