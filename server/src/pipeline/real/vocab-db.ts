// Loads and saves the vocabulary (table thing_vocab) and builds the real pair model from it.
import type { PoolClient } from 'pg';
import { one, q } from '../../db';
import type { PairModel } from '../../scoring/cluster';
import { Vocab, vocabPairModel, type VocabEntry } from './vocab';

export async function loadVocab(): Promise<Vocab> {
  const rows = await q<{ param: number; id: number; label: string; vec: number[]; n: number }>('select param, id, label, vec, n from thing_vocab order by param, id');
  return new Vocab(rows.map((r): VocabEntry => ({ param: r.param, id: r.id, label: r.label, vec: Float32Array.from(r.vec), n: r.n })));
}

export async function saveVocab(vocab: Vocab, c?: PoolClient) {
  const run = (sql: string, params: unknown[]) => (c ? c.query(sql, params) : q(sql, params));
  for (const e of vocab.fresh()) {
    await run('insert into thing_vocab (param, id, label, vec, n) values ($1,$2,$3,$4,$5) on conflict (param, id) do update set n = excluded.n', [e.param, e.id, e.label, Array.from(e.vec), e.n]);
    e.fresh = false;
  }
  for (const e of vocab.touched()) await run('update thing_vocab set n = $3 where param = $1 and id = $2', [e.param, e.id, e.n]);
}

// the pair model is rebuilt only when the vocabulary has changed
let cached: { stamp: string; model: PairModel } | null = null;
export async function realPairModel(): Promise<PairModel> {
  const s = await one<{ n: string; at: string | null }>('select count(*) n, max(created_at)::text at from thing_vocab');
  const stamp = `${s?.n}|${s?.at}`;
  if (!cached || cached.stamp !== stamp) cached = { stamp, model: vocabPairModel(await loadVocab()) };
  return cached.model;
}
