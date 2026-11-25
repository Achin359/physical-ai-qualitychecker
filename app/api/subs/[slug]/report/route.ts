import { bad, route } from '@/lib/api';
import { buildReport } from '@/lib/report';

type Ctx = { params: Promise<{ slug: string }> };

// cached per version: the browser keeps it until a new version is published
export const GET = route<Ctx>('viewer', async (req, _u, { params }) => {
  const { slug } = await params;
  const r = await buildReport(slug);
  if (!r) return bad('No such submission', 404);
  const etag = `"${slug}-v${r.version}"`;
  if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: { ETag: etag } });
  return new Response(JSON.stringify(r), { headers: { 'Content-Type': 'application/json', ETag: etag, 'Cache-Control': 'private, no-cache' } });
});
