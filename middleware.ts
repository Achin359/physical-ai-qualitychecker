import { NextResponse, type NextRequest } from 'next/server';
import { jwtVerify } from 'jose';

const OPEN = ['/login', '/api/auth/login', '/api/health'];

// everything needs a session; route handlers then check roles
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (OPEN.some((p) => pathname === p) || pathname.startsWith('/_next') || pathname === '/favicon.ico') return NextResponse.next();
  const token = req.cookies.get('dr_session')?.value;
  let ok = false;
  if (token) try { await jwtVerify(token, new TextEncoder().encode(process.env.AUTH_SECRET || 'dev-only-secret-change-me-dev-only-secret')); ok = true; } catch {}
  if (ok) return NextResponse.next();
  if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  const url = req.nextUrl.clone(); url.pathname = '/login'; url.searchParams.set('next', pathname);
  return NextResponse.redirect(url);
}
export const config = { matcher: ['/((?!_next/static|_next/image).*)'] };
