import { Pool, type PoolClient } from 'pg';

const g = globalThis as unknown as { __pool?: Pool };

export function pool() {
  if (!g.__pool) {
    if (!process.env.DATABASE_URL) { try { process.loadEnvFile('.env'); } catch {} } // scripts run outside Next
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    g.__pool = new Pool({ connectionString: url, max: 10 });
  }
  return g.__pool;
}

export async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  const r = await pool().query(sql, params);
  return r.rows as T[];
}

export async function one<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  return (await q<T>(sql, params))[0] ?? null;
}

export async function tx<T>(fn: (c: PoolClient) => Promise<T>) {
  const c = await pool().connect();
  try {
    await c.query('begin');
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (e) {
    await c.query('rollback');
    throw e;
  } finally {
    c.release();
  }
}

export async function closePool() {
  if (g.__pool) { await g.__pool.end(); g.__pool = undefined; }
}
