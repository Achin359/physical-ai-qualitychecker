// Sessions are a signed JWT in an httpOnly cookie. Roles: viewer < planner < ops < admin.
//   viewer  : read every page
//   planner : save the shared selection
//   ops     : record submissions, rescore, mappings, check for / run updates
//   admin   : create submissions, start / hold / stop the scoring host
import { SignJWT, jwtVerify } from 'jose';
import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { one } from './db';

export const ROLES = ['viewer', 'planner', 'ops', 'admin'] as const;
export type Role = (typeof ROLES)[number];
export type Session = { email: string; name: string; role: Role };
export const COOKIE = 'dr_session';

const secret = () => new TextEncoder().encode(process.env.AUTH_SECRET || 'dev-only-secret-change-me-dev-only-secret');

export async function signSession(s: Session) {
  return new SignJWT(s).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('7d').sign(secret());
}

export async function verifySession(token: string | undefined): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    return { email: String(payload.email), name: String(payload.name), role: payload.role as Role };
  } catch {
    return null;
  }
}

export async function currentUser() {
  return verifySession((await cookies()).get(COOKIE)?.value);
}

export const atLeast = (r: Role, min: Role) => ROLES.indexOf(r) >= ROLES.indexOf(min);

// for route handlers: returns the session, or a 401/403 response to send back
export async function requireRole(min: Role): Promise<Session | NextResponse> {
  const s = await currentUser();
  if (!s) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  if (!atLeast(s.role, min)) return NextResponse.json({ error: `Needs the ${min} role; you are ${s.role}.` }, { status: 403 });
  return s;
}

export async function login(email: string, password: string) {
  const u = await one<{ email: string; name: string; role: Role; password_hash: string }>('select * from users where lower(email) = lower($1)', [email]);
  if (!u || !(await bcrypt.compare(password, u.password_hash))) return null;
  return { email: u.email, name: u.name, role: u.role } as Session;
}

export const hashPassword = (p: string) => bcrypt.hash(p, 10);
