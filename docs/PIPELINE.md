# The real pipeline

`PIPELINE=mock` (the default) generates demo data. `PIPELINE=real` reads your bucket and runs models. Everything after the per-video reading (grouping, scores, plans, ledger) is the same code for both.

## What happens to a new video

1. **List.** The folders of the submission are listed. Expected layout: `<folder>/lead_id_<lead>/episode_uuid_<uuid>/stereo.mp4`. Episode id is `aw__<lead>__<uuid>`.
2. **Diff.** Only videos not yet scored are processed. Leads in the re-score queue are read again.
3. **Read** (ffmpeg, per video): length, 12 evenly spaced stills (left eye of side-by-side stereo), and quality statistics from grey copies of the stills (blur, dark, overexposed, dropped frames, how static the picture is). Each still is a separate seek, so a long video is not downloaded.
4. **Describe** (vision model, one request per video): the scene card (workspace, layout, objects, tools, materials, workflow), a one-line description, a difficulty grade with the hardest moment, and whether the footage is repetitive. If Awign's labels are missing, it also picks L1 / L2 / L3 / skill / job from the lists in the buyer config.
5. **Save.** That reading is written to `episode_raw` at once. A run that stops half way, or a later run, never pays for the same video twice (same object key and size).
6. **Vocabulary.** The six descriptions are embedded and turned into category ids (`thing_vocab`): exact text match, else the nearest known label at cosine ≥ `VOCAB_SIM`, else a new id. These ids are `episodes.things`.
7. **Group, rank, publish.** Same as the mock.

Videos that cannot be read are listed in `pipeline_failures`, shown in the run message and in `GET /api/subs/<slug>/status` (`failures`), and tried again on the next update.

## Settings

| Variable | Meaning | Default |
| --- | --- | --- |
| `PIPELINE` | `real` or `mock` | `mock` |
| `STORAGE` | `s3` (any S3-compatible store) or `fs` (a local folder) | `s3` |
| `STORAGE_ENDPOINT` | For Cloudflare R2: `https://<account-id>.r2.cloudflarestorage.com`. Leave empty for AWS S3 | |
| `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY` | A read-only key for the bucket. Empty on AWS uses the instance role | |
| `STORAGE_REGION` | `auto` for R2 | `auto` with an endpoint, else `ap-south-1` |
| `STORAGE_PREFIX` | Only list folders under this path | |
| `STORAGE_ROOT` | With `STORAGE=fs`: the folder that holds `<bucket>/<folder>/…` | |
| `VIDEO_FILE` | File name of an episode's video | `stereo.mp4` |
| `STEREO` | `auto` (frames wider than 2.4:1 are side-by-side), `sbs`, `none` | `auto` |
| `KEYFRAMES`, `KEYFRAME_WIDTH` | Stills per video and their width in pixels | `12`, `768` |
| `VISION_BASE_URL`, `VISION_MODEL`, `VISION_API_KEY` | An OpenAI-compatible chat endpoint that accepts images | |
| `EMBED_BASE_URL`, `EMBED_MODEL`, `EMBED_API_KEY`, `EMBED_DIMS` | An OpenAI-compatible embeddings endpoint | |
| `PIPELINE_CONCURRENCY` | Videos in flight at once | `8` |
| `VOCAB_SIM` | Cosine at which a new label joins a known one | `0.86` |
| `PAIR_SAME`, `PAIR_TAU`, `PAIR_ALPHA` | Pair model (see below) | `0.95`, `0.78`, `18` |
| `BLUR_VAR_MIN`, `DARK_MEAN_MAX`, `BRIGHT_MEAN_MIN`, `STATIC_DIFF_MAX`, `STATIC_SHARE_REP` | Quality thresholds | `40`, `45`, `210`, `4`, `0.7` |
| `DIFFICULTY_RUBRIC` | Replaces the built-in difficulty wording in the prompt | |

Model endpoints that work as-is: a self-hosted server such as vLLM or Ollama (`http://<gpu-box>:8000/v1`), Gemini through its OpenAI-compatible endpoint (`https://generativelanguage.googleapis.com/v1beta/openai`, model e.g. `gemini-3.8-flash`, key = Gemini API key), or OpenAI.

### Awign's own labels

Put a `metadata.json` in the lead's folder (`lead_id_<lead>/metadata.json`) or next to the video; the episode's file wins. Recognised keys (any case): `l1` / `environment_l1`, `l2` / `location`, `l3` / `scene`, `skill` / `skill_group`, `job` / `job_family`, `difficulty`, `operator_id`, `task_id`, `business`, `city`. Without it, the vision model fills L1 to job and Awign's difficulty label is `unknown`.

## Try it without credentials

```bash
createdb reports_real
export DATABASE_URL=postgres://postgres@127.0.0.1:5432/reports_real AUTH_SECRET=<32+ chars>
export PIPELINE=real STORAGE=fs STORAGE_ROOT=./sample-bucket
export VISION_BASE_URL=http://127.0.0.1:8089/v1 VISION_MODEL=stub EMBED_BASE_URL=http://127.0.0.1:8089/v1 EMBED_MODEL=stub
npm run db:migrate && npm run db:seed      # users only when PIPELINE=real
npm run sample:bucket                      # 24 short clips: 8 scenes, 3 clips each
npm run stub:models &                      # stand-in vision + embedding server
npm run dev & npm run worker &                  # API + worker (in server/); then `cd ../web && npm run dev`
```

Sign in as admin, start the host, type bucket `awign-sample`, tick `batch-1`, create. The stand-in server understands nothing about pictures: it gives identical stills identical answers, which is enough to exercise every step. Expect 8 scenes of 3.

## What is a starting point, not a finished model

| Piece | State | To finish |
| --- | --- | --- |
| Difficulty rubric in the prompt | Generic wording | Paste the buyer's definition into `DIFFICULTY_RUBRIC` (or `server/src/pipeline/real/prompt.ts`), then compare against the buyer's grades on a scored delivery |
| Pair model (`vocabPairModel`) | A logistic curve on label similarity with three hand-set numbers | Have a person judge a few hundred look-alike pairs per thing; fit `PAIR_TAU` and `PAIR_ALPHA` to those. A trained model can replace it behind the same `PairModel` function |
| `VOCAB_SIM` | 0.86, untested on your embedding model | Too low merges different places into one id (score drops); too high splits repeats (score rises). Check it against the six scored deliveries: the hours-kept share at rule 3 should land near the table in the Method page |
| Quality thresholds | Sensible for 320x180 grey stills | Review the flagged list on real footage and adjust |
| Buyer line | Fitted on shares from the original pipeline | Shares from this pipeline will differ somewhat. Re-run the six scored deliveries through it and re-enter them on the Method page so the line is fitted on its own shares |

The last row matters most: **do not read a /40 score from the real pipeline as the buyer's score until the line has been re-fitted on this pipeline's own shares.**

## Compute cost

Measured here (2 old Xeon cores, local file): reading one 15-minute 2560x720 video (probe + 12 stills + quality) takes about 1.2 core-seconds; the 12 stills total about 120 kB. Over the network from a bucket, allow 2 to 5 seconds. The vision model is the cost that matters.

Rough figures for the whole reference pool (31,630 episodes, 9,682 h), prices as of 10 Dec 2026:

| Route | Work | Cost |
| --- | --- | --- |
| Reading video (CPU) | 10 to 45 core-hours | Negligible on any box |
| Vision model self-hosted on one L4 GPU | 4 to 8 s per video: 35 to 70 GPU-hours | E2E L4 at ₹49/h: ₹1,700 to ₹3,400. AWS g6.8xlarge at $2.42/h (Mumbai): $85 to $170 |
| Vision model on Gemini Flash | About 13k input + 700 output tokens per video | About $390 at $0.75 / $3.75 per 1M tokens (through 31 Dec 2026), about $780 at $1.50 / $7.50 after. Flash-Lite roughly $140 to $180. Batch mode halves these |
| Embeddings, grouping, scoring | Minutes | Negligible |

Per video: `cost = input_tokens × price_in + output_tokens × price_out` (API), or `seconds_per_video ÷ 3600 × box_price_per_hour` (self-hosted). The self-hosted time per video and tokens per still are estimates; time the first few hundred videos and read `usage` from the API to replace them. Each video is paid for once.
