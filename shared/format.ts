// Display helpers shared by the API and the web app. Formatting only: no scoring formula lives here.

export const fmtH = (h: number | null | undefined) => (h == null ? 'n/a' : h === 0 ? '0 h' : h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h >= 100 ? `${Math.round(h).toLocaleString('en-US')} h` : h >= 10 ? `${h.toFixed(0)} h` : `${h.toFixed(1)} h`);
export const pct = (x: number | null | undefined) => (x == null || isNaN(x) ? 'n/a' : x > 0 && x < 0.095 ? `${(100 * x).toFixed(1)}%` : `${Math.round(100 * x)}%`);
export const num = (n: number) => Number(n).toLocaleString('en-US');
export const sc10 = (s: number | null | undefined) => (s == null ? 'n/a' : s < 0.995 ? s.toFixed(2) : s < 9.995 && Math.round(s * 10) >= 100 ? '9.9' : (Math.round(s * 10) / 10).toFixed(1));
export const sc40 = (x: number | null | undefined) => (x == null || isNaN(x) ? 'n/a' : (Math.round(x * 10) / 10).toFixed(1));
export const mmss = (t: number) => { t = Math.max(0, Math.round(t)); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; };
export const plural = (n: number, w: string, p?: string) => `${num(n)} ${n === 1 ? w : p || w + 's'}`;

// a stable number in [0, 1) from a string: colours the placeholder tiles so look-alikes look alike
export function hash01(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100000) / 100000;
}

export const PARAMS = ['workspace', 'layout', 'objects', 'tools', 'materials', 'workflow'] as const;
export const PARAM_LABEL: Record<string, string> = { workspace: 'Workspace', layout: 'Layout', objects: 'Objects', tools: 'Tools', materials: 'Materials', workflow: 'Workflow' };
export const ALL_MASK = 63;
export const PAGE_N = 100;
