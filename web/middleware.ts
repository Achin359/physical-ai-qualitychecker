import { NextResponse, type NextRequest } from 'next/server';

// Pages without a session cookie go to /login. The API checks the session itself on every request,
// so the web app needs no secret and makes no decision about who may see what.
const OPEN = ['/login'];
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith('/api/') || OPEN.includes(pathname) || pathname === '/favicon.ico') return NextResponse.next();
  if (req.cookies.get('dr_session')?.value) return NextResponse.next();
  const url = req.nextUrl.clone(); url.pathname = '/login'; url.searchParams.set('next', pathname);
  return NextResponse.redirect(url);
}
export const config = { matcher: ['/((?!_next/static|_next/image).*)'] };
