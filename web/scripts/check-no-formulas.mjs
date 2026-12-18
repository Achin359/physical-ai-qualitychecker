// Fails the build if the browser bundle carries the scoring model: the line, its constants or the fitting code.
// Everything that computes a score lives in server/; the web app only shows results.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../.next/static', import.meta.url).pathname;
const BANNED = [
  '0.01382', '54.9577', '83.2992', '82.5057', '15.4309', '13.5158', '3.2114', // line coefficients of every version
  'pRepeat', 'keptShare', 'buyerScore', 'groupScenes', // scoring functions (names survive in some builds)
];
const hits = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(js|map|json|html)$/.test(f)) { const s = readFileSync(p, 'utf8'); for (const b of BANNED) if (s.includes(b)) hits.push(`${p.slice(ROOT.length + 1)}: ${b}`); } } };
try { walk(ROOT); } catch { console.error('No .next/static: run next build first.'); process.exit(2); }
if (hits.length) { console.error('Scoring code reached the browser bundle:\n' + hits.join('\n')); process.exit(1); }
console.log('No scoring constants or functions in the browser bundle.');
