// Asks a vision model to describe one episode from its stills. Speaks the OpenAI chat-completions format, which
// self-hosted servers (vLLM, Ollama), Gemini's OpenAI-compatible endpoint and OpenAI itself all accept:
//   VISION_BASE_URL  e.g. http://localhost:8000/v1  or  https://generativelanguage.googleapis.com/v1beta/openai
//   VISION_MODEL     the model name the endpoint expects
//   VISION_API_KEY   optional for local servers
import { z } from 'zod';
import { systemPrompt, userPrompt, type LabelOptions } from './prompt';

const str = z.preprocess((v) => (v == null ? '' : String(v)), z.string()).transform((s) => s.trim().replace(/\s+/g, ' ').slice(0, 200));
const list = z.preprocess((v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]), z.array(z.preprocess((v) => String(v ?? ''), z.string())))
  .transform((a) => a.map((s) => s.trim().replace(/\s+/g, ' ').slice(0, 80)).filter(Boolean).slice(0, 6));

export const VisionOut = z.object({
  work_kind: str, workspace: str, layout: str, objects: list, tools: list, materials: list, workflow: str,
  description: str.optional().default(''),
  difficulty: z.preprocess((v) => { const s = String(v ?? '').trim().toLowerCase(); return s.startsWith('h') ? 'Hard' : s.startsWith('m') ? 'Medium' : s.startsWith('e') ? 'Easy' : 'unknown'; }, z.enum(['Easy', 'Medium', 'Hard', 'unknown'])),
  hard_moment: z.preprocess((v) => (v == null || v === '' || String(v).toLowerCase() === 'null' ? null : String(v).trim().slice(0, 200)), z.string().nullable()).optional().default(null),
  repetitive: z.preprocess((v) => v === true || String(v).toLowerCase() === 'true', z.boolean()).optional().default(false),
  environment_l1: str.optional(), location_l2: str.optional(), scene_l3: str.optional(), skill: str.optional(), job: str.optional(),
});
export type VisionOut = z.infer<typeof VisionOut>;

// models sometimes wrap JSON in a code fence or add a sentence around it
export function parseModelJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch { /* fall through */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
  throw new Error('the vision model did not return JSON');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const base = (u: string) => u.replace(/\/+$/, '');

export async function postJson(url: string, key: string | undefined, body: unknown, tries = Number(process.env.MODEL_RETRIES || 4)): Promise<any> {
  let last = '';
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(Number(process.env.MODEL_TIMEOUT_MS || 120000)) });
      if (r.ok) return await r.json();
      last = `${r.status} ${(await r.text()).slice(0, 200)}`;
      if (r.status !== 429 && r.status < 500) break; // a bad request will not get better
    } catch (e) { last = (e as Error).message; }
    if (i < tries - 1) await sleep(Math.min(30000, 1000 * 2 ** i));
  }
  throw new Error(`model request failed: ${last}`);
}

export function visionConfigured() { return !!(process.env.VISION_BASE_URL && process.env.VISION_MODEL); }

export async function describe(jpegs: Buffer[], durSec: number, labels: LabelOptions | null): Promise<VisionOut> {
  if (!visionConfigured()) throw new Error('Set VISION_BASE_URL and VISION_MODEL to describe video.');
  const content: unknown[] = [{ type: 'text', text: userPrompt(jpegs.length, durSec, labels) }];
  for (const j of jpegs) content.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${j.toString('base64')}` } });
  const body: Record<string, unknown> = {
    model: process.env.VISION_MODEL, temperature: 0, max_tokens: Number(process.env.VISION_MAX_TOKENS || 900),
    messages: [{ role: 'system', content: systemPrompt() }, { role: 'user', content }],
  };
  if (process.env.VISION_JSON_MODE !== 'off') body.response_format = { type: 'json_object' };
  // thinking models spend the answer budget on reasoning first; describing stills needs none (Gemini: "none")
  if (process.env.VISION_REASONING_EFFORT) body.reasoning_effort = process.env.VISION_REASONING_EFFORT;
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt++) { // one more try when the answer is not usable JSON
    const r = await postJson(`${base(process.env.VISION_BASE_URL!)}/chat/completions`, process.env.VISION_API_KEY, body);
    const text = r?.choices?.[0]?.message?.content;
    try {
      const out = VisionOut.parse(parseModelJson(typeof text === 'string' ? text : Array.isArray(text) ? text.map((p: { text?: string }) => p.text || '').join('') : ''));
      if (!out.workspace || !out.work_kind) throw new Error('the vision model left the workspace or work kind empty');
      return out;
    } catch (e) { lastErr = e as Error; }
  }
  throw lastErr!;
}
