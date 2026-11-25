import { NextResponse } from 'next/server';
import { q } from './db';
import { requireRole, type Role, type Session } from './auth';

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
export const bad = (error: string, status = 400) => json({ error }, status);

// wraps a route: checks the role, logs the action, turns thrown errors into JSON
export function route<C>(min: Role, fn: (req: Request, user: Session, ctx: C) => Promise<Response>, audit?: string) {
  return async (req: Request, ctx: C) => {
    const u = await requireRole(min);
    if (u instanceof NextResponse) return u;
    try {
      const res = await fn(req, u, ctx);
      if (audit && res.ok) await q('insert into events (user_email, event, props) values ($1,$2,$3)', [u.email, 'audit', { action: audit, path: new URL(req.url).pathname }]).catch(() => {});
      return res;
    } catch (e) {
      const err = e as Error & { status?: number };
      return bad(err.message || 'Something went wrong', err.status || 500);
    }
  };
}

export async function body<T>(req: Request): Promise<T> {
  try { return (await req.json()) as T; } catch { return {} as T; }
}
