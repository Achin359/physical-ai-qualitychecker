// Builds a small local "bucket" of synthetic clips with ffmpeg, laid out like the real one, so the real pipeline can
// be run end to end without credentials (STORAGE=fs). Clips of the same scene show the same still picture at
// different lengths, which is exactly what a repeat is.
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const COLORS = ['0x1f77b4', '0xff7f0e', '0x2ca02c', '0xd62728', '0x9467bd', '0x8c564b', '0xe377c2', '0x7f7f7f', '0xbcbd22', '0x17becf', '0x393b79', '0x637939'];

const ff = (args: string[]) => new Promise<void>((res, rej) => execFile(process.env.FFMPEG_PATH || 'ffmpeg', args, { timeout: 120000 }, (e, _o, err) => (e ? rej(new Error(String(err || e.message).slice(-300))) : res())));

export type SampleClip = { lead: string; uuid: string; scene: number; seconds: number; path: string };

// scenes: how many different pictures; repeats: clips per scene (each its own lead); stereo: side-by-side frames
export async function makeSampleBucket(root: string, bucket: string, prefix: string, o: { scenes?: number; repeats?: number; stereo?: boolean; dark?: boolean; start?: number } = {}) {
  const scenes = o.scenes ?? 6, repeats = o.repeats ?? 3, out: SampleClip[] = [];
  for (let s = 0; s < scenes; s++) {
    for (let r = 0; r < repeats; r++) {
      const n = (o.start ?? 0) + s * repeats + r;
      const lead = `L${String(1000 + n)}`, uuid = `0000${String(n).padStart(4, '0')}-aaaa-4bbb-8ccc-${String(s).padStart(12, '0')}`;
      const dir = join(root, bucket, prefix, `lead_id_${lead}`, `episode_uuid_${uuid}`);
      await mkdir(dir, { recursive: true });
      const seconds = 6 + 3 * r, path = join(dir, 'stereo.mp4');
      const color = o.dark ? '0x050505' : COLORS[s % COLORS.length];
      // a flat colour with boxes whose position depends on the scene: the same picture for the whole clip (encoded
      // losslessly so every still of a scene is identical, which the stand-in model server relies on)
      const one = `color=c=${color}:s=320x180:r=10:d=${seconds},drawbox=x=${20 + 23 * (s % 9)}:y=${15 + 11 * (s % 7)}:w=90:h=60:color=white@0.9:t=fill,drawbox=x=${200 - 17 * (s % 8)}:y=${100 - 9 * (s % 6)}:w=60:h=50:color=black@0.9:t=fill,drawgrid=w=40:h=30:t=1:color=gray@0.6`;
      const src = o.stereo ? `${one},split[a][b];[a][b]hstack` : one;
      await ff(['-v', 'error', '-y', '-f', 'lavfi', '-i', src, '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0', '-pix_fmt', 'yuv420p', path]);
      if (r === 0) await writeFile(join(dir, 'metadata.json'), JSON.stringify({ operator_id: `OP${100 + s}`, task_id: `Task${String(s).padStart(4, '0')}`, difficulty: ['Easy', 'Medium', 'Hard'][s % 3], city: 'Delhi' }));
      out.push({ lead, uuid, scene: s, seconds, path });
    }
  }
  return out;
}
