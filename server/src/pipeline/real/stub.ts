// Stand-in model server for trying the real pipeline without a GPU or an API key. It answers the two endpoints the
// pipeline calls (/v1/chat/completions and /v1/embeddings) deterministically: the same stills always get the same
// scene card, and the same text always gets the same vector. It understands nothing about the pictures.
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';

const WORK = ['sorting small parts', 'folding garments', 'chopping vegetables', 'soldering a board', 'packing boxes', 'stitching a seam', 'assembling a fixture', 'labelling jars'];
const PLACE = ['tiled prep station in a restaurant kitchen', 'cluttered repair bench in a phone repair shop', 'bright sewing station in a sewing factory', 'concrete assembly line in a factory', 'wooden crafting table in a workshop', 'narrow stockroom in a retail store'];
const LAYOUT = ['long bench along a wall', 'island table in the middle', 'floor-level mat', 'l-shaped counter'];
const OBJ = ['boxes', 'jars', 'garments', 'phones', 'circuit boards', 'vegetables', 'bolts', 'trays'];
const TOOL = ['knife', 'scissors', 'soldering iron', 'screwdriver', 'tape gun', 'sewing machine'];
const MAT = ['cardboard', 'cotton fabric', 'steel', 'plastic film', 'wood', 'glass'];
const FLOW = ['pick, inspect, place', 'measure, cut, stack', 'clean, sort, pack', 'open, fix, close'];
const L1 = ['Food and Beverage', 'Repair Services', 'Clothing and Fashion', 'Industrial Manufacturing', 'Creative Workshops', 'Retail and Consumer Goods'];
const L2 = ['Home Kitchen', 'Phone Repair Shop', 'Sewing Factory', 'Manufacturing Factory', 'Handcraft Workshop', 'Retail Store'];
const SKILL = ['Food Preparation & Cooking', 'Repair & Maintenance', 'Clothing & Laundry', 'Assembly & Installation', 'Tool Use & Technical Manipulation', 'Inventory & Stock Management'];
const JOB = ['Cook', 'Mobile phone repair technician', 'Tailor / seamstress', 'Assembler', 'Art framer', 'Stock clerk'];

export function stubCard(firstImage: string) {
  const h = createHash('sha1').update(firstImage).digest();
  const at = <T,>(xs: T[], i: number) => xs[h[i] % xs.length];
  const p = h[1] % PLACE.length, diff = ['Easy', 'Medium', 'Hard'][h[9] % 3];
  return {
    work_kind: at(WORK, 0), workspace: PLACE[p], layout: at(LAYOUT, 2), objects: [at(OBJ, 3), at(OBJ, 4)], tools: [at(TOOL, 5)], materials: [at(MAT, 6)], workflow: at(FLOW, 7),
    description: `The operator is ${at(WORK, 0)} at a ${at(LAYOUT, 2)}.`, difficulty: diff, hard_moment: diff === 'Hard' ? 'aligns a small part into a recessed slot' : null, repetitive: false,
    environment_l1: L1[p], location_l2: L2[p], scene_l3: PLACE[p].split(' in ')[0].split(' ').slice(1).join(' '), skill: SKILL[p], job: JOB[p],
  };
}

export function stubVector(text: string, dims = 64) {
  const v: number[] = [];
  for (let i = 0; v.length < dims; i++) for (const b of createHash('sha256').update(`${i}|${text}`).digest()) { if (v.length < dims) v.push(b / 127.5 - 1); }
  return v;
}

export function startStubModels(port = Number(process.env.STUB_PORT || 8089)): Promise<{ server: Server; url: string; calls: { chat: number; embed: number } }> {
  const calls = { chat: 0, embed: 0 };
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const send = (code: number, data: unknown) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
      try {
        const j = body ? JSON.parse(body) : {};
        if (req.url?.endsWith('/chat/completions')) {
          calls.chat++;
          const parts = (j.messages?.find((m: { role: string }) => m.role === 'user')?.content || []) as { type: string; image_url?: { url: string } }[];
          const first = parts.find((p) => p.type === 'image_url')?.image_url?.url || '';
          return send(200, { choices: [{ message: { role: 'assistant', content: '```json\n' + JSON.stringify(stubCard(first)) + '\n```' } }] });
        }
        if (req.url?.endsWith('/embeddings')) {
          calls.embed++;
          const input: string[] = Array.isArray(j.input) ? j.input : [j.input];
          return send(200, { data: input.map((t, index) => ({ index, embedding: stubVector(String(t)) })) });
        }
        send(404, { error: 'not found' });
      } catch (e) { send(400, { error: (e as Error).message }); }
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => { const a = server.address(); resolve({ server, url: `http://127.0.0.1:${typeof a === 'object' && a ? a.port : port}/v1`, calls }); }));
}
