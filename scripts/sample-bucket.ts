// Makes a local sample bucket for the real pipeline:  npm run sample:bucket -- [root=./sample-bucket] [bucket=awign-sample] [folder=batch-1]
import { makeSampleBucket } from '../lib/pipeline/real/sample';

async function main() {
  const [root = './sample-bucket', bucket = 'awign-sample', prefix = 'batch-1'] = process.argv.slice(2);
  const clips = await makeSampleBucket(root, bucket, prefix, { scenes: 8, repeats: 3 });
  console.log(`${clips.length} clips in ${root}/${bucket}/${prefix}`);
  console.log(`Run with:  PIPELINE=real STORAGE=fs STORAGE_ROOT=${root} VISION_BASE_URL=http://127.0.0.1:8089/v1 VISION_MODEL=stub EMBED_BASE_URL=http://127.0.0.1:8089/v1 EMBED_MODEL=stub`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
