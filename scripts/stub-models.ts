// Stand-in vision + embedding server for local runs of the real pipeline:  npm run stub:models
import { startStubModels } from '../lib/pipeline/real/stub';

startStubModels().then(({ url }) => console.log(`stub models listening on ${url} (set VISION_BASE_URL and EMBED_BASE_URL to this)`));
