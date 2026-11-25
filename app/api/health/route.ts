import { one } from '@/lib/db';
import { json } from '@/lib/api';

export async function GET() {
  try { await one('select 1'); return json({ ok: true }); } catch (e) { return json({ ok: false, error: (e as Error).message }, 503); }
}
