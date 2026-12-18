// Where the video lives. Two backends behind one small interface:
//   s3 : any S3-compatible store. Cloudflare R2, AWS S3, MinIO. Set STORAGE_ENDPOINT for anything that is not AWS.
//   fs : a local folder laid out like the bucket (STORAGE_ROOT/<bucket>/<prefix>/lead_id_<id>/episode_uuid_<uuid>/stereo.mp4),
//        for trying the real pipeline without credentials.
// Expected layout under a folder (prefix):  lead_id_<lead>/episode_uuid_<uuid>/stereo.mp4
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { VideoRef } from '../types';

export type StoredObject = { key: string; size: number };
export interface Storage {
  kind: 's3' | 'fs';
  listFolders(bucket: string): Promise<string[]>; // top-level folders that could hold leads
  listObjects(bucket: string, prefix: string): Promise<StoredObject[]>; // every object under the folder
  input(bucket: string, key: string): Promise<string>; // something ffmpeg can open: a signed URL or a path
  readText(bucket: string, key: string): Promise<string | null>;
}

export const VIDEO_FILE = () => process.env.VIDEO_FILE || 'stereo.mp4';

// lead and episode from an object key, or null when the key is not an episode's video
export function parseVideoKey(key: string, file = VIDEO_FILE()): { lead: string; uuid: string } | null {
  const m = key.match(/(?:^|\/)lead_id_([^/]+)\/episode_uuid_([^/]+)\/([^/]+)$/);
  if (!m || m[3].toLowerCase() !== file.toLowerCase()) return null;
  return { lead: m[1], uuid: m[2] };
}

const mbps = () => Number(process.env.VIDEO_MBPS_EST || 8); // only for the "about N hours" guess before a video is opened

export function toVideoRefs(bucket: string, prefix: string, objects: StoredObject[]): VideoRef[] {
  const out: VideoRef[] = [];
  for (const o of objects) {
    const p = parseVideoKey(o.key);
    if (p) out.push({ id: `aw__${p.lead}__${p.uuid}`, lead: p.lead, uuid: p.uuid, bucket, prefix, key: o.key, size: o.size, dur_est: o.size ? (o.size * 8) / (mbps() * 1e6) : undefined });
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : 1));
}

// ---------- S3-compatible ----------
// `client` only needs send(); tests pass a stub.
type S3Like = { send: (cmd: any) => Promise<any> };

// videos named in a lead sheet. The episode id is the segment folder the file sits in (…/<SESSION>_001/EGO/stereo.mp4
// gives <SESSION>_001), falling back to the folder that holds the file.
export function refsFromList(bucket: string, videos: { lead: string; key: string }[]): VideoRef[] {
  return videos.map(({ lead, key }) => {
    const parts = key.split('/').filter(Boolean), dirs = parts.slice(0, -1);
    const seg = dirs.slice().reverse().find((d) => /_\d{2,4}$/.test(d)) || dirs.at(-1) || parts[0];
    return { id: `aw__${lead}__${seg}`, lead, uuid: seg, bucket, prefix: dirs.slice(0, 3).join('/'), key };
  });
}

export async function createS3Storage(client?: S3Like): Promise<Storage> {
  const { S3Client, ListObjectsV2Command, GetObjectCommand } = await import('@aws-sdk/client-s3');
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
  const endpoint = process.env.STORAGE_ENDPOINT || undefined;
  const keyId = process.env.STORAGE_ACCESS_KEY_ID, secret = process.env.STORAGE_SECRET_ACCESS_KEY;
  const real = new S3Client({
    region: process.env.STORAGE_REGION || (endpoint ? 'auto' : 'ap-south-1'),
    endpoint, forcePathStyle: !!endpoint,
    credentials: keyId && secret ? { accessKeyId: keyId, secretAccessKey: secret } : undefined, // else the default chain (instance role)
  });
  const c: S3Like = client || real;
  const slash = (p: string) => (p && !p.endsWith('/') ? `${p}/` : p);
  return {
    kind: 's3',
    async listFolders(bucket) {
      const root = slash(process.env.STORAGE_PREFIX || '');
      const out: string[] = []; let token: string | undefined;
      do {
        const r = await c.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: root, Delimiter: '/', ContinuationToken: token }));
        for (const p of r.CommonPrefixes || []) if (p.Prefix) out.push(p.Prefix.replace(/\/$/, ''));
        token = r.IsTruncated ? r.NextContinuationToken : undefined;
      } while (token);
      return out.sort();
    },
    async listObjects(bucket, prefix) {
      const out: StoredObject[] = []; let token: string | undefined;
      do {
        const r = await c.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: slash(prefix), ContinuationToken: token }));
        for (const o of r.Contents || []) if (o.Key) out.push({ key: o.Key, size: Number(o.Size || 0) });
        token = r.IsTruncated ? r.NextContinuationToken : undefined;
      } while (token);
      return out;
    },
    async input(bucket, key) {
      return getSignedUrl(real, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: Number(process.env.STORAGE_URL_TTL || 3600) });
    },
    async readText(bucket, key) {
      try { const r = await c.send(new GetObjectCommand({ Bucket: bucket, Key: key })); return (await r.Body?.transformToString()) ?? null; }
      catch (e) { const n = (e as { name?: string; $metadata?: { httpStatusCode?: number } }); if (n.name === 'NoSuchKey' || n.$metadata?.httpStatusCode === 404) return null; throw e; }
    },
  };
}

// ---------- local folder ----------
export function createFsStorage(root = process.env.STORAGE_ROOT || ''): Storage {
  if (!root) throw new Error('STORAGE=fs needs STORAGE_ROOT (a folder laid out like the bucket)');
  const safe = (s: string) => { if (s.split('/').includes('..')) throw new Error('bad path'); return s; };
  async function walk(dir: string, rel: string, out: StoredObject[]) {
    let names: import('node:fs').Dirent[];
    try { names = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const d of names) {
      const p = join(dir, d.name), r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) await walk(p, r, out); else if (d.isFile()) out.push({ key: r, size: (await stat(p)).size });
    }
  }
  return {
    kind: 'fs',
    async listFolders(bucket) {
      try { return (await readdir(join(root, safe(bucket)), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort(); } catch { return []; }
    },
    async listObjects(bucket, prefix) {
      const out: StoredObject[] = [];
      await walk(join(root, safe(bucket), safe(prefix)), prefix, out);
      return out;
    },
    async input(bucket, key) { return join(root, safe(bucket), safe(key)); },
    async readText(bucket, key) { try { return await readFile(join(root, safe(bucket), safe(key)), 'utf8'); } catch { return null; } },
  };
}

export async function createStorage(): Promise<Storage> {
  return process.env.STORAGE === 'fs' ? createFsStorage() : createS3Storage();
}
