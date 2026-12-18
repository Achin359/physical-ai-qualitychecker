// Reads one video with ffmpeg: its length, a handful of evenly spaced stills for the vision model, and simple
// quality statistics from small grey copies of the same stills. Each still is a separate seek, so only a few
// megabytes of a long video are ever downloaded.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const FFMPEG = () => process.env.FFMPEG_PATH || 'ffmpeg';
const FFPROBE = () => process.env.FFPROBE_PATH || 'ffprobe';

// `input` is cut out of error text: for a bucket it is a signed URL, which must not end up in the database or on screen
function run(cmd: string, args: string[], timeoutMs: number, input: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout);
      const why = err.killed ? `timed out after ${Math.round(timeoutMs / 1000)} s` : String(stderr || err.message).split(input).join('<video>').trim().split('\n').slice(-2).join(' ').replace(/\[[^\]]*@ 0x[0-9a-f]+\]\s*/g, '').slice(0, 300);
      reject(new Error(`${cmd.split('/').pop()} could not read the video: ${why}`));
    });
  });
}

export type Probe = { dur: number; width: number; height: number; fps: number; frames: number | null };

const ratio = (s: string | undefined) => { if (!s) return 0; const [a, b] = s.split('/').map(Number); return b ? a / b : a || 0; };

export async function probe(input: string): Promise<Probe> {
  const out = await run(FFPROBE(), ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,nb_frames,duration:format=duration', '-of', 'json', input], 60000, input);
  const j = JSON.parse(out) as { streams?: { width?: number; height?: number; r_frame_rate?: string; nb_frames?: string; duration?: string }[]; format?: { duration?: string } };
  const s = j.streams?.[0];
  if (!s?.width || !s.height) throw new Error('no video stream');
  const dur = Number(j.format?.duration || s.duration || 0);
  if (!(dur > 0)) throw new Error('video has no duration');
  return { dur, width: s.width, height: s.height, fps: ratio(s.r_frame_rate), frames: s.nb_frames && Number(s.nb_frames) > 0 ? Number(s.nb_frames) : null };
}

export const GRAY_W = 320, GRAY_H = 180;
export type Stills = { times: number[]; jpegs: Buffer[]; grays: Uint8Array[] };

// side-by-side stereo: keep the left eye. STEREO = auto (default: very wide frames are stereo) | sbs | none
export function leftEyeCrop(p: Pick<Probe, 'width' | 'height'>) {
  const mode = process.env.STEREO || 'auto';
  return mode === 'sbs' || (mode === 'auto' && p.width / p.height > 2.4) ? 'crop=iw/2:ih:0:0,' : '';
}

export async function stills(input: string, p: Probe, n = Number(process.env.KEYFRAMES || 12), width = Number(process.env.KEYFRAME_WIDTH || 768)): Promise<Stills> {
  const dir = await mkdtemp(join(tmpdir(), 'sc-stills-'));
  try {
    // evenly spaced, away from the very start and end
    const times = Array.from({ length: n }, (_, i) => +(((i + 0.5) / n) * p.dur).toFixed(2));
    const crop = leftEyeCrop(p), args: string[] = ['-v', 'error', '-nostdin', '-y'];
    // keyframe-only (default): take the keyframe at or before each time instead of decoding up to the exact frame.
    // Same picture of the scene for a fraction of the CPU on long-GOP 4K footage. STILLS_EXACT=1 for exact frames.
    // Not `-skip_frame nokey`: with it ffmpeg drops the still whenever the seek does not land on a keyframe.
    const fast = process.env.STILLS_EXACT !== '1', threads = process.env.FFMPEG_THREADS || '2';
    for (const t of times) args.push(...(fast ? ['-noaccurate_seek'] : []), '-threads', threads, '-ss', String(t), '-i', input);
    times.forEach((_, i) => {
      args.push('-map', `${i}:v:0`, '-frames:v', '1', '-vf', `${crop}scale=${width}:-2`, '-q:v', '5', join(dir, `${i}.jpg`));
      args.push('-map', `${i}:v:0`, '-frames:v', '1', '-vf', `${crop}scale=${GRAY_W}:${GRAY_H},format=gray`, '-f', 'rawvideo', join(dir, `${i}.gray`));
    });
    await run(FFMPEG(), args, Number(process.env.FFMPEG_TIMEOUT_MS || 180000), input);
    const jpegs: Buffer[] = [], grays: Uint8Array[] = [], kept: number[] = [];
    for (let i = 0; i < n; i++) {
      try {
        const [j, g] = await Promise.all([readFile(join(dir, `${i}.jpg`)), readFile(join(dir, `${i}.gray`))]);
        if (j.length && g.length === GRAY_W * GRAY_H) { jpegs.push(j); grays.push(new Uint8Array(g)); kept.push(times[i]); }
      } catch { /* a seek past the last frame gives no still; skip it */ }
    }
    if (!jpegs.length) throw new Error('no stills could be read');
    return { times: kept, jpegs, grays };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// ---------- quality from the grey stills ----------
export const mean = (g: Uint8Array) => { let s = 0; for (let i = 0; i < g.length; i++) s += g[i]; return s / g.length; };

// variance of the 3x3 Laplacian: low means few sharp edges (blur)
export function laplacianVar(g: Uint8Array, w = GRAY_W, h = GRAY_H) {
  let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
    s += v; s2 += v * v; n++;
  }
  const m = s / n; return s2 / n - m * m;
}

export const meanAbsDiff = (a: Uint8Array, b: Uint8Array) => { let s = 0; for (let i = 0; i < a.length; i += 3) s += Math.abs(a[i] - b[i]); return s / Math.ceil(a.length / 3); };

export type QualityStats = { blur: number; dark: number; bright: number; dropped: number; flags: string[]; static_share: number };

// Shares are over the stills (0..1). Thresholds are starting points: tune them on real footage (see docs/PIPELINE.md).
export function quality(grays: Uint8Array[], p: Probe): QualityStats {
  const T = { blur: Number(process.env.BLUR_VAR_MIN || 40), dark: Number(process.env.DARK_MEAN_MAX || 45), bright: Number(process.env.BRIGHT_MEAN_MIN || 210), still: Number(process.env.STATIC_DIFF_MAX || 4) };
  const n = grays.length || 1;
  const means = grays.map(mean);
  const blur = grays.filter((g) => laplacianVar(g) < T.blur).length / n;
  const dark = means.filter((m) => m < T.dark).length / n, bright = means.filter((m) => m > T.bright).length / n;
  // frames the container holds against what its frame rate promises over the duration
  const dropped = p.frames && p.fps > 0 ? Math.max(0, Math.min(1, 1 - p.frames / (p.dur * p.fps))) : 0;
  let same = 0; for (let i = 1; i < grays.length; i++) if (meanAbsDiff(grays[i - 1], grays[i]) < T.still) same++;
  const static_share = grays.length > 1 ? same / (grays.length - 1) : 0;
  const r3 = (x: number) => +x.toFixed(3);
  const flags = [blur > 0.15 && 'blurry', dark > 0.2 && 'dark', bright > 0.2 && 'overexposed', dropped > 0.01 && 'dropped frames'].filter(Boolean) as string[];
  return { blur: r3(blur), dark: r3(dark), bright: r3(bright), dropped: r3(dropped), flags, static_share: r3(static_share) };
}
