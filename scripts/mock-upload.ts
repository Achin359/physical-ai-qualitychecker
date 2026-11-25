// Simulates new video landing in the bucket: grows a folder (or adds one).
//   npm run mock:upload -- awign-ots batch-nov-10 120     (add 120 videos to that folder)
import { closePool, q } from '../lib/db';

async function main() {
  const [bucket, prefix, add] = process.argv.slice(2);
  if (!bucket || !prefix) throw new Error('usage: mock:upload <bucket> <prefix> [videos=50]');
  const n = Number(add || 50);
  await q('insert into mock_folders (bucket, prefix, videos) values ($1,$2,$3) on conflict (bucket, prefix) do update set videos = mock_folders.videos + $3', [bucket, prefix, n]);
  console.log(`${bucket}/${prefix}: +${n} videos`);
  await closePool();
}
main().catch((e) => { console.error(e.message); process.exit(1); });
