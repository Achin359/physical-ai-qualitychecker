// Mock pipeline adapter: stands in for the GPU box. Given bucket folders, it deterministically "finds" videos and
// "describes" them: labels, the six things, cards, quality, footage difficulty. Scenes come from real grouping code
// (lib/scoring/cluster.ts) run over these descriptions, so every downstream number is computed, not faked.
// Swap this file for a real adapter (S3 listing + keyframes + embeddings + a vision model) without touching the rest.
import { createHash } from 'node:crypto';
import { one, q } from '../db';
import { hash01 } from '../scoring/cluster';
import { STAGE, type PipelineAdapter, type PipelineEpisode, type Source, type VideoRef } from './types';

export type FolderSpec = { bucket: string; prefix: string; videos: number; layout: string };

export type MockEpisode = {
  id: string; lead: string; uuid: string; dur: number;
  l1: string; l2: string; l3: string; skill: string; job: string; diff: string;
  fdiff: string; fmoment: string | null; op: string; task: string; descr: string; biz: string; city: string;
  quality: { blur: number; dark: number; bright: number; dropped: number; flags: string[] };
  card: { work_kind: string; workspace: string; layout: string; objects: string[]; tools: string[]; materials: string[]; workflow: string };
  things: number[]; rep: boolean; source: string; rec: [string, number, number];
};

function rng(seed: string) {
  let a = Math.floor(hash01(seed) * 2 ** 31) ^ 0x9e3779b9;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = <T,>(r: () => number, xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
const hex = (s: string, n = 24) => createHash('sha1').update(s).digest('hex').slice(0, n);
const uuidOf = (s: string) => { const h = hex(s, 32); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };

// a small slice of the buyer's taxonomy
export const TAXONOMY: Record<string, Record<string, string[]>> = {
  'Food and Beverage': { 'Restaurant Kitchen': ['Prep Station', 'Cooking Line', 'Dishwashing Area'], Bakery: ['Dough Prep Area', 'Baking Station'], 'Food Stall': ['Food Stall Kitchen', 'Counter'] },
  'Clothing and Fashion': { 'Sewing Factory': ['Sewing Station', 'Cutting Table', 'Ironing Station'], 'Tailor Shop': ['Stitching Area', 'Counter'] },
  'Repair Services': { 'Electronics Repair': ['Repair Bench', 'Soldering Station'], 'Phone Repair Shop': ['Repair Workbench', 'Counter'], 'Auto Repair': ['Service Bay', 'Parts Room'] },
  'Industrial Manufacturing': { 'Manufacturing Factory': ['Assembly Line', 'Packaging Station', 'Production Floor'], 'Metal Fabrication Workshop': ['Welding Area', 'Grinding Station'] },
  Home: { 'Home Kitchen': ['Kitchen Counter', 'Kitchen Sink'], 'Laundry Room': ['Folding Area', 'Ironing Area'], 'Living Room': ['Floor', 'Table'] },
  'Retail and Consumer Goods': { 'Retail Store': ['Checkout Counter', 'Stockroom', 'Shelf Area'], 'Grocery Store': ['Produce Section', 'Store Aisle'] },
  'Construction and Hardware': { 'Construction Site': ['Field / outdoor', 'Material Storage'], 'Hardware Store': ['Counter', 'Stockroom'] },
  'Agriculture and Farming': { 'Agriculture Farm': ['Vegetable Field', 'Packing Shed'], 'Plant Nursery': ['Potting Area'] },
  'Creative Workshops': { 'Handcraft Workshop': ['Crafting Table', 'Painting Station'], 'Pottery Studio': ['Wheel Area'] },
  'Healthcare and Pharmacy': { Pharmacy: ['Pharmacy Counter', 'Storage Room'] },
  'Cleaning and Sanitation': { 'Cleaning Service': ['Washing Area', 'Supplies Storage'] },
  'Automotive and Transport': { 'Scooter Repair Shop': ['Service Bay', 'Workbench'] },
};
const L1_WEIGHTS: Record<string, number> = { 'Food and Beverage': 14, 'Clothing and Fashion': 16, 'Repair Services': 12, 'Industrial Manufacturing': 9, Home: 10, 'Retail and Consumer Goods': 8, 'Construction and Hardware': 6, 'Agriculture and Farming': 12, 'Creative Workshops': 7, 'Healthcare and Pharmacy': 2, 'Cleaning and Sanitation': 2, 'Automotive and Transport': 4 };
const SKILL: Record<string, [string, string][]> = {
  'Food and Beverage': [['Food Preparation & Cooking', 'Cook'], ['Dish Handling', 'Dishwasher'], ['Packing & Bagging', 'Food processing worker']],
  'Clothing and Fashion': [['Clothing & Laundry', 'Tailor / seamstress'], ['Tool Use & Technical Manipulation', 'Tailor / seamstress']],
  'Repair Services': [['Repair & Maintenance', 'Mobile phone repair technician'], ['Electronics & Diagnostics', 'Electronics technician']],
  'Industrial Manufacturing': [['Assembly & Installation', 'Assembler'], ['Packing & Bagging', 'Packaging operator'], ['Tool Use & Technical Manipulation', 'Machine operator']],
  Home: [['Organization & Tidying', 'Housekeeper'], ['Clothing & Laundry', 'Laundry worker'], ['Food Preparation & Cooking', 'Cook']],
  'Retail and Consumer Goods': [['Inventory & Stock Management', 'Stock clerk'], ['Retail & Service Operations', 'Retail salesperson']],
  'Construction and Hardware': [['Construction & Building', 'Construction laborer'], ['Tool Use & Technical Manipulation', 'Handyman']],
  'Agriculture and Farming': [['Agriculture & Farm Work', 'Farmworker'], ['Packing & Bagging', 'Farmworker']],
  'Creative Workshops': [['Tool Use & Technical Manipulation', 'Art framer'], ['Assembly & Installation', 'Potter']],
  'Healthcare and Pharmacy': [['Healthcare & Caregiving', 'Pharmacy technician']],
  'Cleaning and Sanitation': [['Cleaning & Sanitation', 'Cleaner']],
  'Automotive and Transport': [['Mechanical / Automotive Work', 'Mechanic']],
};
const WORK = ['sorting small parts', 'folding garments', 'chopping vegetables', 'soldering a board', 'packing boxes', 'stitching a seam', 'assembling a fixture', 'labelling jars', 'repotting plants', 'wiping surfaces', 'restocking a shelf', 'tightening bolts', 'kneading dough', 'trimming fabric', 'polishing metal'];
const LAYOUTS = ['long bench along a wall', 'island table in the middle', 'floor-level mat', 'L-shaped counter', 'two facing tables', 'narrow aisle with shelving', 'open yard', 'corner desk'];
const OBJECTS = ['boxes', 'jars', 'garments', 'phones', 'circuit boards', 'vegetables', 'bolts', 'pots', 'trays', 'bags', 'labels', 'bottles', 'tiles', 'cables', 'buttons'];
const TOOLS = ['knife', 'scissors', 'soldering iron', 'screwdriver', 'tape gun', 'iron', 'sewing machine', 'pliers', 'brush', 'wrench', 'scale', 'cloth'];
const MATS = ['cardboard', 'cotton fabric', 'steel', 'plastic film', 'wood', 'soil', 'dough', 'glass', 'paper', 'rubber'];
const FLOWS = ['pick, inspect, place', 'measure, cut, stack', 'clean, sort, pack', 'open, fix, close', 'fold, stack, wrap', 'mix, shape, tray'];
const WS_ADJ = ['cluttered', 'bright', 'dim', 'tidy', 'cramped', 'spacious', 'tiled', 'concrete-floored', 'wooden', 'outdoor'];
const CITIES = ['Bengaluru Urban', 'Delhi', 'Pune', 'Hyderabad', 'Chennai', 'Jaipur', 'Kolkata'];
const MOMENTS = ['guides a needle along a narrow seam', 'places a tiny screw into a recessed hole', 'controls thin film while sealing', 'aligns a connector into a small port'];

type Archetype = { l1: string; l2: string; l3: string; skill: string; job: string; things: number[]; biz: string; city: string };

// archetypes per bucket: the "places and workflows" the collector films; a few are filmed very often (Zipf)
function archetypes(bucket: string, n: number): Archetype[] {
  const r = rng(`arch|${bucket}`);
  const l1s = Object.keys(L1_WEIGHTS), total = l1s.reduce((a, k) => a + L1_WEIGHTS[k], 0);
  return Array.from({ length: n }, (_, i) => {
    let x = r() * total, l1 = l1s[0];
    for (const k of l1s) { x -= L1_WEIGHTS[k]; if (x <= 0) { l1 = k; break; } }
    const l2 = pick(r, Object.keys(TAXONOMY[l1])), l3 = pick(r, TAXONOMY[l1][l2]);
    const [skill, job] = pick(r, SKILL[l1]);
    return { l1, l2, l3, skill, job, things: [i * 7 + 1, Math.floor(r() * LAYOUTS.length), Math.floor(r() * 40), Math.floor(r() * 30), Math.floor(r() * 20), Math.floor(r() * 12)], biz: `Business ${Math.floor(r() * 60) + 1}`, city: pick(r, CITIES) };
  });
}

const PERTURB = [0.12, 0.18, 0.3, 0.25, 0.32, 0.2]; // chance each thing differs from its archetype

export function generateFolder(f: FolderSpec): MockEpisode[] {
  const nArch = Math.max(8, Math.round(f.videos / 2.6));
  const A = archetypes(f.bucket, Math.max(nArch, 40));
  const out: MockEpisode[] = [];
  let made = 0, li = 0;
  while (made < f.videos) {
    const key = `${f.bucket}/${f.prefix}/lead${li}`;
    const r = rng(key);
    const lead = hex(key, 24);
    const segs = Math.min(f.videos - made, r() < 0.82 ? 1 : r() < 0.7 ? 2 : 3);
    // Zipf-ish: low archetype indexes are filmed far more often
    const a = A[Math.min(A.length - 1, Math.floor(Math.pow(r(), 1.8) * A.length))];
    const op = String(5017000 + Math.floor(r() * Math.max(10, f.videos / 25)));
    const diff = r() < 0.35 ? 'Easy' : r() < 0.6 ? 'Medium' : 'Hard';
    const baseThings = a.things.map((v, i) => (r() < PERTURB[i] ? v + 1000 + Math.floor(r() * 500) : v));
    for (let s = 1; s <= segs; s++) {
      const rs = rng(`${key}|seg${s}`);
      const uuid = uuidOf(`${key}|seg${s}`);
      const things = baseThings.map((v, i) => (rs() < PERTURB[i] / 3 ? v + 2000 + Math.floor(rs() * 500) : v));
      const fhard = diff === 'Hard' ? rs() < 0.85 : diff === 'Medium' ? rs() < 0.5 : rs() < 0.2;
      const blur = rs() < 0.08 ? 0.2 + rs() * 0.4 : rs() * 0.06, dark = rs() < 0.04 ? 0.3 : 0, bright = rs() < 0.03 ? 0.25 : 0, dropped = rs() < 0.05 ? 0.02 + rs() * 0.05 : 0;
      const flags = [blur > 0.15 && 'blurry', dark > 0.2 && 'dark', bright > 0.2 && 'overexposed', dropped > 0.01 && 'dropped frames'].filter(Boolean) as string[];
      const work = WORK[(things[5] + things[0]) % WORK.length];
      out.push({
        id: `aw__${lead}__${uuid}`, lead, uuid, dur: Math.round(240 + Math.exp(rs() * 2.2) * 120),
        l1: a.l1, l2: a.l2, l3: a.l3, skill: a.skill, job: a.job, diff,
        fdiff: fhard ? 'Hard' : diff === 'Easy' ? 'Easy' : 'Medium', fmoment: fhard ? pick(rs, MOMENTS) : null,
        op, task: `Task${String(things[5] * 13 + (things[0] % 97)).padStart(4, '0')}`,
        descr: `The operator is ${work} at a ${LAYOUTS[things[1] % LAYOUTS.length]}.`,
        biz: a.biz, city: a.city,
        quality: { blur: +blur.toFixed(3), dark, bright, dropped: +dropped.toFixed(3), flags },
        card: {
          work_kind: work, workspace: `${WS_ADJ[things[0] % WS_ADJ.length]} ${a.l3.toLowerCase()} in a ${a.l2.toLowerCase()}`,
          layout: LAYOUTS[things[1] % LAYOUTS.length],
          objects: [OBJECTS[things[2] % OBJECTS.length], OBJECTS[(things[2] + 5) % OBJECTS.length]],
          tools: [TOOLS[things[3] % TOOLS.length]], materials: [MATS[things[4] % MATS.length]], workflow: FLOWS[things[5] % FLOWS.length],
        },
        things, rep: rs() < 0.08, source: `${f.bucket}/${f.prefix}`, rec: [lead, s, segs],
      });
      made++;
    }
    li++;
  }
  return out;
}

export const estimateHours = (videos: number) => Math.round((videos * 14) / 60);

// ---------- the mock as a pipeline adapter ----------
// "Listing" generates every episode of the folders (it is free here); "processing" walks the stages with a short
// delay so the progress bar has something to show, then hands back the episodes for the new ids.
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function folderEpisodes(sources: Source[]) {
  const out: MockEpisode[] = [];
  for (const s of sources)
    for (const prefix of s.prefixes) {
      const f = await one<FolderSpec>('select * from mock_folders where bucket = $1 and prefix = $2', [s.bucket, prefix]);
      if (f) out.push(...generateFolder(f));
    }
  const seen = new Set<string>();
  return out.filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)));
}

const toEpisode = ({ rec: _rec, ...e }: MockEpisode): PipelineEpisode => e;

export const mockAdapter: PipelineAdapter & { delayMs?: number } = {
  name: 'mock',
  async listFolders(bucket) {
    const rows = await q<{ prefix: string; videos: number; layout: string }>('select prefix, videos, layout from mock_folders where bucket = $1 order by prefix', [bucket]);
    return rows.map((r) => ({ ...r, hours_est: estimateHours(r.videos) }));
  },
  async folderExists(bucket, prefix) {
    return !!(await one('select 1 from mock_folders where bucket = $1 and prefix = $2', [bucket, prefix]));
  },
  async listVideos(sources) {
    return (await folderEpisodes(sources)).map((e): VideoRef => {
      const [bucket, ...rest] = e.source.split('/');
      return { id: e.id, lead: e.lead, uuid: e.uuid, bucket, prefix: rest.join('/'), key: `${rest.join('/')}/lead_id_${e.lead}/episode_uuid_${e.uuid}/stereo.mp4`, dur_est: e.dur };
    });
  },
  async process(refs, progress) {
    const delay = this.delayMs ?? Number(process.env.STAGE_DELAY_MS ?? 600);
    for (let i: number = STAGE.workers; i <= STAGE.label; i++) {
      await progress.stage(i, i === STAGE.embed ? `${refs.length} of ${refs.length} episodes embedded` : `${refs.length} new episodes`);
      if (delay) await sleep(delay);
    }
    const want = new Set(refs.map((r) => r.id));
    const sources = new Map<string, Set<string>>();
    for (const r of refs) sources.set(r.bucket, (sources.get(r.bucket) || new Set()).add(r.prefix));
    const all = await folderEpisodes([...sources.entries()].map(([bucket, p]) => ({ bucket, prefixes: [...p] })));
    return { episodes: all.filter((e) => want.has(e.id)).map(toEpisode), failed: [] };
  },
};
