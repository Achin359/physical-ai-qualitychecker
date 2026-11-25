import { NextResponse } from 'next/server';
import { COOKIE, login, signSession } from '@/lib/auth';
import { body } from '@/lib/api';

export async function POST(req: Request) {
  const { email, password } = await body<{ email?: string; password?: string }>(req);
  const s = email && password ? await login(email, password) : null;
  if (!s) return NextResponse.json({ error: 'Wrong email or password.' }, { status: 401 });
  const res = NextResponse.json({ user: s });
  res.cookies.set(COOKIE, await signSession(s), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 7 * 86400 });
  return res;
}
