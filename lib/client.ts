'use client';
// browser helpers: JSON fetch with readable errors, analytics, CSV download

export class ApiError extends Error { status: number; data: unknown; constructor(m: string, s: number, d: unknown) { super(m); this.status = s; this.data = d; } }

export async function api<T = any>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const r = await fetch(path, { method: init?.method || (init?.body ? 'POST' : 'GET'), cache: 'no-store', headers: init?.body ? { 'Content-Type': 'application/json' } : undefined, body: init?.body ? JSON.stringify(init.body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError((d as { error?: string }).error || `The server answered ${r.status}`, r.status, d);
  return d as T;
}

export function track(event: string, props: Record<string, unknown> = {}) {
  try { const b = JSON.stringify({ event, props }); if (!navigator.sendBeacon?.('/api/t', new Blob([b], { type: 'application/json' }))) fetch('/api/t', { method: 'POST', body: b, keepalive: true, headers: { 'Content-Type': 'application/json' } }); } catch {}
}

const cell = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function downloadCSV(name: string, rows: unknown[][]) {
  const blob = new Blob([rows.map((r) => r.map(cell).join(',')).join('\n') + '\n'], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

export const fmtWhen = (iso?: string | null) => { if (!iso) return ''; const d = new Date(iso); return isNaN(+d) ? String(iso) : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };

export function ls<T>(key: string, fallback: T): T { try { const v = localStorage.getItem(key); return v == null ? fallback : (JSON.parse(v) as T); } catch { return fallback; } }
export function lsSet(key: string, v: unknown) { try { v == null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(v)); } catch {} }
