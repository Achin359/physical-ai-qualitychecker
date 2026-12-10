// Adds a user, or changes an existing user's role and password:
//   npm run user:create -- <email> <role: viewer|planner|ops|admin> <password> [name]
import { hashPassword, ROLES, type Role } from '../lib/auth';
import { closePool, q } from '../lib/db';

async function main() {
  const [email, role, password, ...name] = process.argv.slice(2);
  if (!email || !role || !password) throw new Error('usage: user:create <email> <viewer|planner|ops|admin> <password> [name]');
  if (!ROLES.includes(role as Role)) throw new Error(`role must be one of ${ROLES.join(', ')}`);
  if (password.length < 10) throw new Error('password must be at least 10 characters');
  await q('insert into users (email, name, role, password_hash) values ($1,$2,$3,$4) on conflict (email) do update set role = $3, password_hash = $4, name = $2',
    [email.trim().toLowerCase(), name.join(' ') || email.split('@')[0], role, await hashPassword(password)]);
  console.log(`${email}: ${role}`);
  await closePool();
}
main().catch((e) => { console.error(e.message); process.exit(1); });
