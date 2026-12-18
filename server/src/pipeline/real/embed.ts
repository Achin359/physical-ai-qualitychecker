// Text embeddings for the labels of the six things, through an OpenAI-compatible /embeddings endpoint:
//   EMBED_BASE_URL, EMBED_MODEL, EMBED_API_KEY (optional), EMBED_DIMS (optional: ask for shorter vectors)
// Vectors are returned unit-length so a dot product is the cosine similarity.
import { postJson } from './vision';

export function unit(v: ArrayLike<number>): Float32Array {
  let s = 0; for (let i = 0; i < v.length; i++) s += v[i] * v[i];
  const n = Math.sqrt(s) || 1, out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] / n;
  return out;
}

export function embedConfigured() { return !!(process.env.EMBED_BASE_URL && process.env.EMBED_MODEL); }

export async function embed(texts: string[], batch = Number(process.env.EMBED_BATCH || 64)): Promise<Float32Array[]> {
  if (!embedConfigured()) throw new Error('Set EMBED_BASE_URL and EMBED_MODEL to embed labels.');
  const out: Float32Array[] = [];
  for (let i = 0; i < texts.length; i += batch) {
    const body: Record<string, unknown> = { model: process.env.EMBED_MODEL, input: texts.slice(i, i + batch) };
    if (process.env.EMBED_DIMS) body.dimensions = Number(process.env.EMBED_DIMS);
    const r = await postJson(`${process.env.EMBED_BASE_URL!.replace(/\/+$/, '')}/embeddings`, process.env.EMBED_API_KEY, body);
    const data = (r?.data || []) as { index?: number; embedding: number[] }[];
    if (data.length !== Math.min(batch, texts.length - i)) throw new Error('the embedding endpoint returned the wrong number of vectors');
    data.slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).forEach((d) => out.push(unit(d.embedding)));
  }
  return out;
}
