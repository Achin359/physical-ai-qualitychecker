// First-boot setup for a deployed instance (run by scripts/start.sh after migrations). Does nothing once set up.
//   ADMIN_EMAIL + ADMIN_PASSWORD  create the first admin when there are no users (password: 10+ characters)
//   DEMO_USERS=1                  create the four demo users instead (well-known passwords: local use only)
//   DEMO_DATA=1                   add the two demo submissions when there are none (mock pipeline only)
import { hashPassword } from '../lib/auth';
import { closePool, one, q } from '../lib/db';
import { seedDemoData, seedDemoUsers } from '../lib/demo';

async function main() {
  const users = Number((await one<{ n: string }>('select count(*) n from users'))!.n);
  if (!users) {
    const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase(), pw = process.env.ADMIN_PASSWORD || '';
    if (email && pw) {
      if (pw.length < 10) throw new Error('ADMIN_PASSWORD must be at least 10 characters.');
      await q("insert into users (email, name, role, password_hash) values ($1,$2,'admin',$3)", [email, process.env.ADMIN_NAME || 'Admin', await hashPassword(pw)]);
      console.log(`bootstrap: created the admin ${email}`);
    } else if (process.env.DEMO_USERS === '1') {
      await seedDemoUsers();
      console.log('bootstrap: created the four demo users (admin@example.com / admin123 and so on). Do not use these on a public address.');
    } else console.log('bootstrap: no users yet. Set ADMIN_EMAIL and ADMIN_PASSWORD and restart, or run: npm run user:create');
  }
  if (process.env.DEMO_DATA === '1' && process.env.PIPELINE !== 'real' && !(await one('select 1 from submissions limit 1'))) {
    await q("update host set state = 'on', started_at = now(), started_by = 'bootstrap', last_busy = now(), stop_reason = null where id = 1");
    await seedDemoData((slug) => console.log('bootstrap: demo submission scored:', slug));
  }
  await closePool();
}
main().catch((e) => { console.error('bootstrap failed:', e.message); process.exit(1); });
