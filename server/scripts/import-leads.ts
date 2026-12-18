// Creates a submission from a lead sheet instead of bucket folders.
//   npx tsx scripts/import-leads.ts <sheet.csv> "<submission name>" [--dry-run]
// The sheet needs a lead id column and a video column. A video cell is one link or a JSON list of links
// (a lead with several segments). Links are path-style object URLs: https://<endpoint>/<bucket>/<key>,
// or s3://<bucket>/<key>. Every video must be in the same bucket. The first update runs from the worker.
import { readFileSync } from 'node:fs';
import { closePool, one, q } from '../src/db';
import { baseConfig } from '../src/model';
import { createStorage } from '../src/pipeline/real/storage';

function parseCSV(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

function splitLink(link: string): { bucket: string; key: string } {
  const u = new URL(link.trim());
  const path = decodeURIComponent(u.pathname).replace(/^\/+/, '');
  if (u.protocol === 's3:') return { bucket: u.hostname, key: path };
  const i = path.indexOf('/');
  if (i < 1) throw new Error(`Not a bucket link: ${link}`);
  return { bucket: path.slice(0, i), key: path.slice(i + 1) };
}

export function readSheet(text: string) {
  const [head, ...body] = parseCSV(text);
  const h = head.map((x) => x.trim().toLowerCase());
  const li = h.findIndex((x) => /lead/.test(x)), vi = h.findIndex((x) => /url|link|video|key|path/.test(x));
  if (li < 0 || vi < 0) throw new Error(`Need a lead id column and a video link column; found: ${head.join(', ')}`);
  const videos: { lead: string; key: string }[] = [], buckets = new Set<string>(), bad: string[] = [];
  for (const r of body) {
    const lead = (r[li] || '').trim(), cell = (r[vi] || '').trim();
    if (!lead || !cell) { bad.push(r.join(',').slice(0, 80)); continue; }
    let links: string[];
    try { links = cell.startsWith('[') ? JSON.parse(cell) : [cell]; } catch { bad.push(lead); continue; }
    for (const l of links) { try { const { bucket, key } = splitLink(l); buckets.add(bucket); videos.push({ lead, key }); } catch { bad.push(lead); } }
  }
  if (buckets.size !== 1) throw new Error(`Videos must all be in one bucket; found ${[...buckets].join(', ') || 'none'}`);
  return { bucket: [...buckets][0], videos, leads: new Set(videos.map((v) => v.lead)).size, bad };
}

async function main() {
  const [file, name, flag] = process.argv.slice(2);
  if (!file || !name) { console.error('usage: import-leads.ts <sheet.csv> "<submission name>" [--dry-run]'); process.exit(2); }
  const s = readSheet(readFileSync(file, 'utf8'));
  console.log(`${s.leads} leads, ${s.videos.length} videos in bucket ${s.bucket}${s.bad.length ? `; ${s.bad.length} rows skipped: ${s.bad.slice(0, 5).join(' | ')}` : ''}`);
  // sheets are often typed by hand: find each video's real key in the bucket, ignoring letter case (EGO vs Ego)
  if (process.env.STORAGE) {
    const st = await createStorage(), byDir = new Map<string, Map<string, string>>();
    const dirOf = (k: string) => k.split('/').slice(0, 3).join('/') + '/';
    const dirs = [...new Set(s.videos.map((v) => dirOf(v.key)))];
    let done = 0;
    await Promise.all(Array.from({ length: 16 }, async () => {
      while (dirs.length) {
        const d = dirs.pop()!, m = new Map<string, string>();
        for (const o of await st.listObjects(s.bucket, d)) m.set(o.key.toLowerCase(), o.key);
        byDir.set(d.toLowerCase(), m);
        if (++done % 200 === 0) console.log(`  checked ${done} folders`);
      }
    }));
    const missing: string[] = [];
    s.videos = s.videos.flatMap((v) => { const real = byDir.get(dirOf(v.key).toLowerCase())?.get(v.key.toLowerCase()); if (!real) { missing.push(`${v.lead} ${v.key}`); return []; } return [{ ...v, key: real }]; });
    console.log(`${s.videos.length} videos found in the bucket${missing.length ? `; ${missing.length} not found:\n  ${missing.slice(0, 10).join('\n  ')}` : ''}`);
  }
  if (flag === '--dry-run') return;
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'submission';
  let slug = base, i = 2;
  while (await one('select 1 from submissions where slug = $1', [slug])) slug = `${base}-${i++}`;
  const sources = [{ bucket: s.bucket, prefixes: [], videos: s.videos }];
  await q('insert into submissions (slug, name, created_by, sources, config) values ($1,$2,$3,$4,$5)', [slug, name.slice(0, 80), 'import', JSON.stringify(sources), baseConfig()]);
  await q("insert into runs (slug, kind, state, started_by) values ($1, 'update', 'queued', 'import')", [slug]);
  console.log(`created /s/${slug}/ and queued its first run`);
}

if (process.argv[1]?.endsWith('import-leads.ts')) main().then(closePool, (e) => { console.error(e.message); closePool(); process.exit(1); });
