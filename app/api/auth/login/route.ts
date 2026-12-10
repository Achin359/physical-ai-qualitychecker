import { NextResponse } from 'next/server';
import { COOKIE, login, signSession } from '@/lib/auth';
import { body } from '@/lib/api';

export async function POST(req: Request) {
  const { email, password } = await body<{ email?: string; password?: string }>(req);
  const s = email && password ? await login(email, password) : null;
  if (!s) return NextResponse.json({ error: 'Wrong email or password.' }, { status: 401 });
  const res = NextResponse.json({ user: s });
  // secure whenever the browser reached us over https (directly or through the host's proxy); plain http only happens
  // on localhost or a private address, where a secure cookie would never be sent back
  const https = (req.headers.get('x-forwarded-proto') || new URL(req.url).protocol.replace(':', '')).split(',')[0].trim() === 'https';
  res.cookies.set(COOKIE, await signSession(s), { httpOnly: true, sameSite: 'lax', secure: https, path: '/', maxAge: 7 * 86400 });
  return res;
}
