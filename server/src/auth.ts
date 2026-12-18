// Sessions are a signed JWT in an httpOnly cookie. Roles: viewer < planner < ops < admin.
//   viewer  : read every page
//   planner : save the shared selection
//   ops     : record submissions, rescore, mappings, check for / run updates
//   admin   : create submissions, start / hold / stop the scoring host
import { SignJWT, jwtVerify } from 'jose';
import bcrypt from 'bcryptjs';
import { one } from './db';

export const ROLES = ['viewer', 'planner', 'ops', 'admin'] as const;
export type Role = (typeof ROLES)[number];
export type Session = { email: string; name: string; role: Role };
export const COOKIE = 'dr_session';

const secret = () => {
  const s = process.env.AUTH_SECRET || '';
  if (s.length < 32 && process.env.NODE_ENV === 'production') throw new Error('Set AUTH_SECRET to a random string of 32 or more characters.');
  return new TextEncoder().encode(s || 'dev-only-secret-change-me-dev-only-secret');
};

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

export const atLeast = (r: Role, min: Role) => ROLES.indexOf(r) >= ROLES.indexOf(min);

export async function login(email: string, password: string) {
  const u = await one<{ email: string; name: string; role: Role; password_hash: string }>('select * from users where lower(email) = lower($1)', [email]);
  if (!u || !(await bcrypt.compare(password, u.password_hash))) return null;
  return { email: u.email, name: u.name, role: u.role } as Session;
}

export const hashPassword = (p: string) => bcrypt.hash(p, 10);
