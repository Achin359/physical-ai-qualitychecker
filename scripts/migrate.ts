import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { closePool, q } from '../lib/db';

async function main() {
  await q('create table if not exists schema_migrations (name text primary key, at timestamptz default now())');
  const done = new Set((await q<{ name: string }>('select name from schema_migrations')).map((r) => r.name));
  const dir = join(process.cwd(), 'db', 'migrations');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    if (done.has(f)) continue;
    await q(readFileSync(join(dir, f), 'utf8'));
    await q('insert into schema_migrations (name) values ($1)', [f]);
    console.log('applied', f);
  }
  await closePool();
}
main().catch((e) => { console.error(e); process.exit(1); });
