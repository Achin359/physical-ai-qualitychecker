import { currentUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { body } from '@/lib/api';

// analytics: who did what, server-side identity
export async function POST(req: Request) {
  const u = await currentUser();
  const { event, props } = await body<{ event?: string; props?: unknown }>(req);
  if (event) await q('insert into events (user_email, event, props, ua) values ($1,$2,$3,$4)', [u?.email ?? null, String(event).slice(0, 80), props ?? {}, req.headers.get('user-agent')?.slice(0, 200) ?? null]).catch(() => {});
  return new Response(null, { status: 204 });
}
