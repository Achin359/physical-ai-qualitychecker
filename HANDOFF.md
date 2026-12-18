# Handoff: Score Calculator (Formant × Awign dataset reports rebuild)

You are picking up a project mid-flight. This file is self-contained: it explains what the product is, every formula it uses, how the rebuild is structured, how to run and test it, and what is left to do. Read it end to end before changing code.

**Owner:** Achin Gupta, Director of Product at Awign. Awign collects egocentric (first-person, head-camera) video of manual work and delivers it to a buyer as robot-learning training data.
**Name:** the product is called **Score Calculator** (it was "Dataset Reports" in the PRD and in the first version of this file).
**State as of 18 Dec 2026:** split into an API service (`server/`, Hono + Postgres: every formula, pipeline, worker) and a web service (`web/`, Next.js: pages only). Model versions (Formant v1, v2, hard-only, Ours) are stored and compared. 44 unit tests and 18 API tests pass. Branch `split-backend-frontend`. Read section 0 first; sections 4 to 6 describe the layout before the split (paths moved from `lib/` to `server/src/`). The code is on GitHub at `Achin359/physical-ai-qualitychecker` (`main` = the first rebuild; branch `score-calculator-updates` = everything described as new below).

---

## 0. Latest: the split and model versions (18 Dec 2026)

**Why.** The original Formant site ships every formula to the browser and computes there, so anyone with a login can copy the model. Here the browser only receives finished numbers.

**Layout.** `server/` owns the database, sign-in, formulas, model versions, pipeline, worker and CSV exports (`server/src/views/*` builds what each page shows; `server/src/state.ts` caches one submission's numbers per view settings). `web/` is pages only; `/api/*` is proxied to `API_URL`. `shared/` holds formatting and response types, no formulas. `web/scripts/check-no-formulas.mjs` fails the build if a line coefficient or scoring function name reaches the browser bundle. The Method page shows the line and the ground-truth shares to admins only.

**Model versions** (`model_versions` table, migration 003; active id in `settings.active_model`, style in `settings.style`):
- Formant v1: a = −15.4309, b = 83.2992, 6 deliveries, fit ± 4.7, held out ± 6.0.
- Formant v2 (**in use**): a = −3.2114, b = 54.9577, 7 deliveries (adds "Submission 21 and 22 Oct", scored 2026-10-27, 19.9 at share 0.4275), fit ± 9.3, held out ± 12.9. This is what the Formant site uses today.
- Formant hard-only: a = −13.5158, b = 82.5057, 6 points, fit ± 5.0, held out ± 11.0. Scores only the hard-graded episodes; cannot be made active.
- Ours v1 = copy of Formant v1. A new scored card (Method page, admin) fits Ours v(n+1) from the latest Ours; it becomes active only if an Ours version is already active.

**Formant comparison (17 Dec).** Same constants, functions, picker weights and caps as ours; the only difference was the line (we had v1, they moved to v2). Their backend precomputes grouping, look-alike probabilities, batch cuts and line fit into JSON; the browser does the rest.

**Running here.** `docker compose up -d --build` → db, api (port 4000, private), web (port 3000). `.env` has `DEMO_USERS=1` for testing (local only).

**Next.** Run the owner's 100 h of footage through the real pipeline (Gemini for vision and embeddings, `PIPELINE_CONCURRENCY` ≈ 8 on the 8-vCPU VM) and report the score under every version. Optional: a Claude vision adapter for a second opinion on the descriptions.

## 1. What the product does

The buyer scores each delivery on a 170-point scorecard. **Visual diversity is worth 40 of those points, and repeated scenes earn nothing.** The platform answers four questions before Awign sends a batch:

1. What will the buyer score this set on visual diversity (out of 40)?
2. Which leads should we drop, or how many hours of new scenes should we add, to hit a target score?
3. For any hand-picked selection of leads, what is the full 100-point scorecard?
4. What have we already submitted, what is on hold, and what is new?

It also runs the scoring pipeline on new video in the storage bucket and tracks distinct hours processed, which drives cost.

### Glossary

| Term | Meaning |
| --- | --- |
| Episode | One video clip. Id format `aw__<lead>__<uuid>`. Has duration `dur` in seconds, labels, a scene card and quality stats. |
| Lead | One recording, usually 1 to 3 episodes (segments). Decisions (submitted / on hold) are made per lead, never per episode. |
| Submission (slug) | One scored set of bucket folders. URL `/s/<slug>/`. |
| Six things | workspace, layout, objects, tools, materials, workflow. A vision model describes each episode on these six. |
| Scene rule k | Two episodes are different scenes when at least k of the counted things differ (k = 1 to 6). Default and buyer-fitted rule: **k = 3**. |
| Scene | A connected group of episodes that are repeats of each other under rule k. |
| Repeat | Any episode in a scene that is not that scene's longest episode. |
| Hours-kept share | Hours left if every scene keeps only its longest episode, divided by total hours. The only input to the buyer-scale score. |
| Pool | Episodes whose lead is not yet submitted. Once any submission is recorded, scores are computed on the pool. |
| Scope | An optional selection; when set, every page scores inside it. |
| Mask | Which of the six things count (6-bit: workspace 1, layout 2, objects 4, tools 8, materials 16, workflow 32; all six = 63). |
| Footage grade | Difficulty graded from the video by the buyer's definition (`fdiff`). Wins over Awign's own label (`diff`) for scoring. |
| Scoring host | A GPU box that runs the pipeline. On only while it has work; turns itself off when idle. |

---

## 2. The original platform (reverse-engineered)

Formant built the original at `formant-awign-reports.vercel.app`. We reverse-engineered it from its live JavaScript and data on 25 Nov 2026. **Do not copy Formant's code.** The rebuild was written fresh from the spec below.

- **Front end:** one vanilla-JS file (`app.js`, about 1,690 lines, 274 functions), hash routing, HTML built as template strings, hand-written SVG charts.
- **Data:** static JSON per submission under `/r/<slug>/[v1|hard]/data/`. `report.json` (44 MB, every episode, loaded on every visit), `customer.json` (formulas and targets), card chunks, look-alike chunks, combo files for custom masks, image sprites.
- **API:** about 13 endpoints under `/api/*` (submissions, status, update, leads ledger, selection, host start/hold/stop, buckets, usage, analytics `/t`). **No auth header was sent and no cookie was set**, so the write endpoints (including starting a `g6.8xlarge`) may be open to anyone with the link. This was flagged but not verified.
- **Scoring host:** AWS `g6.8xlarge`, started from the UI, idle auto-stop.
- **Live snapshot (lead-pool-awign-formant, update 14):** 31,630 episodes, 9,682 h, 926 operators, 19.7 / 40 visual diversity.

A full PRD of the original (formulas, every page, all 292 functions, data model, risks) is a Claude Docs doc owned by Achin, titled *"PRD: Formant × Awign Dataset Reports platform (reverse-engineered)"*. This file repeats everything from it that you need.

---

## 3. Formulas (the core of the product)

All of these live in `lib/scoring/core.ts` (browser and server) and `lib/scoring/cluster.ts` (pipeline side). The parameters are the live values from the original `customer.json`.

### 3.1 Hours-kept share

```
share_k = Σ_scenes max(dur of episodes in scene) / Σ_all dur
```

`1 − share` is shown as "% of the hours are repeats".

### 3.2 Buyer-scale visual diversity (out of 40)

```
V = min(40, a + b × share_3),   a = −15.4309,  b = 83.2992
inverse: shareFor(V) = (V − a) / b
```

The line is fitted at rule 3 on six scored deliveries. Fit error is at most 4.7, held-out error at most 6.0, so show it as a band (±6). Example: 19.7 / 40 corresponds to share 0.4217; 40 / 40 needs share 0.665.

**Re-fit (new).** The line is ordinary least squares of the buyer's score on the share; `fitLine` reproduces a, b, 4.7 and 6.0 exactly from the six rows below. An admin adds a new scored card on the Method page (or `POST /api/model`); `refit` recomputes a, b and both error bands and writes them to every submission. A fit with a falling line or fewer than two distinct shares is refused.

| Delivery | Scored | Buyer's score /40 | Share | Line |
| --- | --- | --- | --- | --- |
| Pilot | 2026-08-18 | 7.7 | 0.276 | 7.6 |
| Set 1 | 2026-09-18 | 6.7 | 0.267 | 6.8 |
| Batch 1 | 2026-10-02 | 15.3 | 0.343 | 13.2 |
| Batch 2 | 2026-10-08 | 12.2 | 0.389 | 16.9 |
| Submission 15 Oct | 2026-10-16 | 22.1 | 0.423 | 19.8 |
| Batch 6 | 2026-11-03 | 21.6 | 0.441 | 21.3 |

### 3.3 Internal diversity score (out of 10)

```
eff = exp(−Σ p_s ln p_s)   over scene sizes (p_s = n_s / N)   = effective number of evenly filmed scenes
S_k = 10 × eff / N
```

10 = no repeats, 5 = every scene filmed twice, 2 = every scene five times. This was verified exactly against the original's numbers (rule 3: 10 × 7,905.7 / 31,630 = 2.499).

### 3.4 Diverse batches (the /10 menu)

The pipeline ranks every repeat for removal. **Ranking (changed):** each step removes the repeat that costs the fewest hours for the score it buys, i.e. the largest (score gain ÷ episode hours) over every scene's shortest remaining repeat. With S = Σ c ln c over scene sizes, score = 10 × exp(−S / n), so the gain from a scene depends only on its size; scenes are bucketed by size with the cheapest repeat on top, which makes a step cost one look per distinct size. On 30,000 mock episodes at rule 3 the 8/10 batch keeps 3,807 h against 3,604 h for the earlier rule (always take from the largest scene), which is still available as `rankAndStats(..., 'largest')`. Each scene's longest episode is never removed and gets rank = number of repeats. For each target t = 1 to 10, `cut` is the number of steps until the score reaches t. An episode is in the t/10 batch when `rank ≥ cut`. Batches are nested.

### 3.5 Removal sequence and plan to a target

`removalSeq`: walk repeats longest first; for each, remove its whole lead (every episode of it still in the set). For each removed episode:

```
T ← T − dur
if it was its scene's longest:  K ← K + (dur of next longest − dur)
```

The share after each lead is K / T. `plan(t)` takes leads off this sequence until share ≥ shareFor(t), and reports leads, episodes, hours removed, hours left and the score after.

The alternative is adding new distinct scenes. h hours of new scenes are all kept, so (K + h) / (T + h) = s gives:

```
h_add = max(0, (s × T − K) / (1 − s)),   s = shareFor(t)
```

Targets offered run from floor(now) + 1 to min(40, max(floor(now) + 4, floor(ceiling) + 1)), with ceiling = 40. The Overview chart plots (score, hours left) along the sequence and draws only each new high.

### 3.6 Full buyer scorecard (out of 100)

Counts are by episode (not hours), and labels equal to "unknown" are skipped.

```
expH(c) = exp(−Σ p_i ln p_i)                          effective number of categories
TV(c, T) = ½ Σ_i | c_i / Σc − T_i / ΣT |              distance to the golden mix; 1 if no targets
```

| Area | Max | Formula | Status |
| --- | --- | --- | --- |
| Visual diversity | 40 | clamp(−15.4309 + 83.2992 × share at rule 3, 0, 40) | Fitted |
| Environment (L1) | 10 | min(10, 0.257 × expH(L1) + 5.71 × (1 − TV(L1))) | Reproduced |
| Location (L2) | 10 | min(10, 0.0651 × expH(L2) + 5.5 × (1 − TV(L2))) | Reproduced |
| Scene (L3) | 10 | min(10, 0.0622 × expH(L3)) | Reproduced |
| Skill | 10 | min(10, 10.99 × expH(skill) / 18) | Reproduced |
| Job | 10 | min(10, 8.89 × expH(job) / 235) | Reproduced |
| Task | 10 | min(10, 0.0697 × expH(L3) × 0.8 + 3.32 × 0.9) | Estimate (L3 is a proxy) |
| Difficulty quality | 20 | see below | Reproduced |
| Requirements quality | 10 | min(10, 7.5 − 0.0375 × max(0, 100 × rep − 20) + 1.8) | Estimate |
| Style quality | 40 | 27.1 (assumed constant), or the buyer's latest style score once an admin enters it | Estimate until entered |

```
Overall = 100 × Σ area points / 170
Overall without style = 100 × (Σ area points − style) / 130      (shown next to the overall on Select)
Difficulty = 20 × exp(−0.01382 × max(0, easy% − E*) − 0.01948 × max(0, medium% − M*))
```

E* and M* come from `caps.difficulty`; currently 0% easy and 0% medium (100% hard bar, since the 3 Nov card), previously 20 / 30. easy% and medium% use the footage grade when present. `rep` is the share of episodes flagged repetitive (self-similar footage).

### 3.7 Probability a pair is a repeat

Each look-alike pair has `same[i]`, the model's probability that thing i is the same. With q_i = 1 − same_i over the counted things:

```
P(repeat) = P(fewer than k of the counted things differ)      Poisson-binomial tail, by DP
```

A note flags disagreement with the grouping: apart but P ≥ 0.65, together but P < 0.35, or 0.35 ≤ P < 0.65 ("close call").

### 3.8 Categories, caps, pull

```
share = n / N (by episode count); over when 100 × share > cap
pull  = ceil((n − c × N) / (1 − c))   with c = cap as a fraction;  pull hours = pull × hours / n
under target when 100 × share < target − 0.5
```

Caps come from `caps.next_delivery` per dimension. Every L1 also gets `env_max` = 20%. Concentration caps: top-5 L1 ≤ 60%, top-10 ≤ 85%, at least 15 environments.

Next-delivery caps (from the buyer's 27 Oct feedback): L1 Food and Beverage, Industrial Manufacturing, Repair Services, Clothing and Fashion at 5.4% each. L2 Sewing Factory, Manufacturing Factory, Handcraft Workshop, Construction Site at 5.0%. Skill: Tool Use 9.9, Assembly 8.4, Agriculture 5.0, Cleaning 7.3. Jobs: Tailor, Assembler, Farmworker, Food processing worker at 5.0.

### 3.9 Best-hours lead picker (greedy)

Each round, value every remaining lead L per second of its footage:

```
v(L) = w_vis × kept_L / d_L + w_hard × (h_L + ½ c_L [only when hardness is by Awign's label]) / d_L + w_rar × r_L − w_rep × rep_L / d_L
```

- kept_L: seconds of L that would become a scene's new longest episode, given what is already picked.
- h_L: hard seconds by the chosen definition; c_L: hard seconds by the buyer's grading.
- r_L: rarity averaged over the lead's episodes × (L1, L2, L3, skill, job). With a target t: max(0, t − current share) / max(t, 0.01); without one: 1 / (1 + count so far). Capped at 1.
- rep_L: seconds flagged repetitive.

| Objective | w_vis | w_hard | w_rar | w_rep |
| --- | --- | --- | --- | --- |
| Overall score | 1.0 | 0.8 | 0.6 | 0.4 |
| Visual diversity | 1.0 | 0.1 | 0.2 | 0.3 |
| Difficulty quality | 0.3 | 1.5 | 0.2 | 0.2 |

Each round adds the top 2% (K = max(1, round(remaining / 50))), then re-values. "Hard work first" runs two stages: hard leads up to H hours, then the rest up to H / (pct / 100) in total.

### 3.10 Within the buyer's caps (quick pick)

Start from the pool. For up to 6 passes, for each L1 over its cap, drop whole leads (repeats before scene-longest, then shortest first) until the category is at or under its cap.

### 3.11 Live progress bar

Never goes backwards within a run. Between server updates it creeps toward the next stage at 0.5 points per minute, stopping 1 point short.

Pipeline stages and start %: Listing the folders 2, Starting workers 4, Extracting keyframes 6, Embedding 40, Gathering fingerprints 60, Describing scenes 62, Labelling from the footage 70, Grouping scenes 76, Building the report 94, Published 100.

### 3.12 Display rules

- Hours: under 1 h → minutes; under 10 → 1 decimal; under 100 → integer; 100 and up → integer with thousands separator.
- Percent: 0 < x < 9.5% → 1 decimal, else integer.
- /10 scores: under 0.995 → 2 decimals; values that would round to 10.0 below 9.995 show 9.9; else 1 decimal.
- /40 scores: 1 decimal.

---

## 4. The rebuild

### 4.1 Stack and decisions

- **Next.js 15 (App Router), React 19, TypeScript 5, Postgres via `pg`** (plain SQL, no ORM).
- **TypeScript must stay on 5.x.** TypeScript 7 (the Go port) breaks Next 15's tsconfig parsing and `@/` path aliases silently fail.
- **Auth:** email + password (bcrypt), session is a signed JWT (`jose`, HS256) in an httpOnly cookie `dr_session`. `middleware.ts` requires a session everywhere except `/login`, `/api/auth/login`, `/api/health`. Route handlers check roles.
- **Roles (ladder):** viewer < planner < ops < admin. viewer reads; planner also saves the shared selection; ops also records submissions, rescores, uploads mappings, checks and runs updates; admin also creates submissions and starts, holds and stops the host.
- **Pipeline switch:** `PIPELINE=mock` (default) is a deterministic generator; `PIPELINE=real` reads the bucket and runs models (§4.4, `docs/PIPELINE.md`). Everything downstream (grouping, scores, plans, ledger) is the same code. The seeded mock data scores about 20 / 40 at rule 3, close to the real 19.7.
- **Improvements over the original:** auth and roles on every route, with writes logged to `events`; a slim report payload (about 1 to 2 MB for 3k episodes, ETag per version) instead of 44 MB, with long fields fetched per episode; custom masks grouped on the server on demand (cached) instead of precomputed combo files; no fake scoring delay; absolute in-page links; keyboard-reachable table rows.

### 4.2 File map

| Path | What |
| --- | --- |
| `lib/scoring/types.ts` | Episode, RuleStats, BuyerConfig, Formulas, Ledger types; `DEFAULT_FORMULAS` |
| `lib/scoring/core.ts` | Every formula in §3, scene grouping and naming, display helpers |
| `lib/scoring/cluster.ts` | `clusterRule` (linear-time bucketing within blocks), `rankAndStats` (removal ranks, menu, curve), `probableRepeatsAll`, `PairModel` type, `sameProb` (mock pair model), `groupAll` |
| `lib/scoring/overview.ts` | Re-exports core plus the "Everything" batch row |
| `lib/config.ts` | `DEFAULT_BUYER_CONFIG`: line, formulas, golden targets, caps, ground truth (trimmed to the mock taxonomy) |
| `lib/pipeline/types.ts`, `adapter.ts` | `PipelineAdapter` interface (list folders, list videos, process), stage names, `getAdapter()` |
| `lib/pipeline/mock.ts` | Mock adapter: `generateFolder(bucket, prefix, videos)` → episodes with labels, six things, cards, quality, footage grade |
| `lib/pipeline/real/storage.ts` | S3-compatible storage (R2, S3, MinIO) and a local-folder backend; key parsing |
| `lib/pipeline/real/video.ts` | ffmpeg: probe, evenly spaced stills (left eye of stereo), quality statistics |
| `lib/pipeline/real/vision.ts`, `prompt.ts`, `embed.ts` | OpenAI-compatible vision and embedding clients; the prompt and difficulty rubric |
| `lib/pipeline/real/vocab.ts`, `vocab-db.ts` | Vocabulary: the six descriptions → category ids; the real pair model |
| `lib/pipeline/real/index.ts` | The real adapter: read, describe, save the raw reading, assign ids, assemble episodes |
| `lib/pipeline/real/stub.ts`, `sample.ts` | Stand-in model server and sample-bucket generator for local runs and tests |
| `lib/pipeline/pairs.ts` | Which pair model is in use (mock or vocabulary-based) |
| `lib/pipeline/run.ts` | `pendingFor` (folder check), `processRun` (list, diff, process new and re-scored, upsert/delete, regroup, carried detection, version) |
| `lib/model.ts` | The buyer model shared by all submissions: current config in `settings`, add / remove a scored card with re-fit, style input |
| `lib/host.ts` | Host state machine: off → starting → on → stopping → off; idle stop; hold |
| `lib/ledger.ts` | Lead id resolution, record / undo submission, rescore queue, mapping upload, shared selection, ledger summary |
| `lib/report.ts` | Report payload, custom-mask grouping, episode detail with look-alikes, closest scenes, usage |
| `lib/status.ts` | Status payload for a submission (latest run, version, pending, host) |
| `lib/auth.ts`, `middleware.ts` | Sessions and roles |
| `lib/api.ts` | `route(minRole, handler, auditName)` wrapper, JSON helpers |
| `lib/db.ts` | Pool, `q`, `one`, `tx`; loads `.env` when run outside Next |
| `lib/client.ts` | Browser fetch helper, analytics beacon, CSV download, localStorage helpers |
| `components/report-context.tsx` | Per-submission state: report, ledger, rule, mask, combo, pool, scope, shared selection (debounced save 1.2 s). `useU()` builds absolute links |
| `components/ui.tsx` | Head, Card, Kpi, BarRow, Table, Pager, Thumb, StatusChip, RulePicker, Banners |
| `components/charts.tsx` | PlanChart, MenuChart, UsageChart (SVG) |
| `components/update-card.tsx` | Update card (check, update, confirm, live %), HostCard |
| `components/top-bar.tsx` | Header, tabs, hours counter, theme, sign out |
| `app/**/page.tsx` | 14 pages (§4.6) |
| `app/api/**/route.ts` | 23 route handlers (§4.5) |
| `db/migrations/001_init.sql`, `002_model_and_pipeline.sql` | Schema (§4.3) |
| `scripts/` | `migrate.ts`, `seed.ts`, `worker.ts`, `mock-upload.ts`, `regroup.ts`, `sample-bucket.ts`, `stub-models.ts`, `test-api.sh` |
| `tests/scoring.test.ts`, `tests/pipeline.test.ts`, `tests/api.test.ts` | 31 + 13 unit tests, 17 API tests |
| `docs/PIPELINE.md` | Real pipeline: settings, local trial, what needs calibrating, compute cost |
| `Dockerfile`, `docker-compose.yml`, `render.yaml`, `scripts/start.sh`, `scripts/bootstrap.ts`, `docs/DEPLOY.md` | Deployment: one image (web + worker), DIY with Compose, hosted with a Render Blueprint, first-boot admin from `ADMIN_EMAIL` / `ADMIN_PASSWORD` |
| `lib/demo.ts`, `scripts/create-user.ts` | Demo users and demo submissions (used by seed and first boot); add or change a user |
| `.github/workflows/ci.yml` | Typecheck, unit tests (installs ffmpeg), build, API tests on Postgres 16 |

### 4.3 Database schema

| Table | Key | Holds |
| --- | --- | --- |
| `users` | id | email, name, password_hash, role |
| `submissions` | slug | name, created_by, sources `[{bucket, prefixes[]}]`, config (BuyerConfig JSON), version (0 = no report yet), built_at, pending (last folder check) |
| `versions` | slug, number | snapshot, note, episodes, hours, hours_processed, added, gone, changed, kept, score |
| `episodes` | slug, id | idx, lead, uuid, dur, l1, l2, l3, skill, job, diff, fdiff, fmoment, op, task, descr, biz, city, quality, card, **things int[6]**, rep, source, added_version |
| `scenes` | slug, episode_id, k | scene, rank, pr (for k = 1 to 6, all six things counted) |
| `rule_stats` | slug, k | stats JSON (scenes, score, eff, repeats, largest, top10, menu, curve) |
| `lead_submissions` | slug, n | name, at, by, leads, already, hours, unknown, held, undone |
| `submission_leads` | slug, n | ids (leads marked submitted in that submission) |
| `lead_decisions` | slug, lead | status 's' or 'h', n. **Rebuilt from history** on every record or undo, so undo is exact |
| `carried` | slug, lead | via (file / mapping), old ids, from_name, hours_before |
| `lead_changes` | id | lead, old, new, kind (removed / rescore), version |
| `rescore_queue` | slug, lead | by, at; consumed by the next run |
| `selections` | slug | ids, from_src, by, at (shared by everyone) |
| `runs` | id | slug, kind (update / check), state (queued / running / done / failed), stage, pct, message, counts |
| `host` | id = 1 | state, type, started_at/by, stopped_at, stop_reason, hold_until, last_busy |
| `mock_folders` | bucket, prefix | videos, layout (what the fake bucket holds) |
| `events` | id | user_email, event, props, ua (analytics and audit) |
| `settings` | key | value JSON. `buyer_config` = the current buyer model new submissions start from |
| `thing_vocab` | param, id | label, vec (embedding), n. The real pipeline's vocabulary for the six things |
| `episode_raw` | bucket, key | size, data (probe, quality, vision answer, metadata). Saved per video so nothing is paid for twice |
| `pipeline_failures` | slug, id | video_key, error, tries. Videos the last run could not read |

`episodes` also has `video_key` (the object key of its video). `submissions.config` carries `model_rev`, bumped on every buyer-model change.

Lead status rule: `submitted` or `hold` from `lead_decisions`; a lead with no decision but in `carried` is `hold`; otherwise `new`.

### 4.4 Pipeline, worker and host

- **Worker** (`npm run worker`): every second it ticks the host state machine; when the host is on it takes the oldest queued update run and calls `processRun`.
- **`processRun`:** ask the adapter to list the videos in the submission's folders, diff against the DB (new / gone), ask it to process the new ones plus any lead in the rescore queue, log removed leads, insert new episodes and update re-read ones in place (they keep `added_version`), record failures, regroup everything (k = 1 to 6, block = L2) with the pair model in use, detect carried leads (same uuid already in another submission), write a version row with the buyer score, bump `submissions.version`.
- **Adapters** (`PipelineAdapter`): `listFolders`, `folderExists`, `listVideos`, `process(refs, progress, {force})`. Mock: generates episodes and walks the stages with `STAGE_DELAY_MS`. Real: see `docs/PIPELINE.md`; in short ffmpeg stills and quality → one vision-model request per video → raw reading saved to `episode_raw` → labels embedded and mapped to ids through `thing_vocab`. Failed videos go to `pipeline_failures` and are retried on the next update.
- **Grouping** (`clusterRule`): within each L2 block, two episodes are joined when fewer than k of the m counted things differ, i.e. when at least r = m − k + 1 are equal. Every episode is bucketed under each of its r-subsets of things and each bucket is joined, which gives exactly the scenes of comparing every pair (tested) in linear time: 30,000 episodes, all six rules, about 2 s. Scenes are connected components (chaining is possible, as in the original). L2 blocking is kept as a rule of the product, not for speed; removing it is now a one-line change in `regroup` (block = '') but it changes scores.
- **Probable repeats** (`probableRepeatsAll`): one pass over pairs for all six rules. Blocks up to 1,500 episodes compare every pair; larger blocks compare only near misses (pairs sharing all but one of the things a repeat needs), and skip rule k = m.
- **Pair model:** mock = `sameProb`; real = `vocabPairModel` (same id → 0.95; different ids → logistic on the cosine of the two labels' embeddings). The real one is a starting point with three hand-set numbers, not a trained model.
- **Mock data:** archetypes per bucket (place + workflow, Zipf-weighted so some are filmed often); each thing perturbed with probability 0.12 to 0.32 per thing; segments of a lead share most things. IDs are SHA-1 based. (An earlier weak hash produced UUID collisions; do not go back to it.)
- **Host:** still a mock state machine. `HOST_BOOT_SECONDS` (15), `HOST_STOP_SECONDS` (5), `HOST_IDLE_MINUTES` (10). Start with a slug queues an update that runs once the host is up. Stop is refused while a run is in progress.

### 4.5 API

All JSON, `cache: no-store`. Errors return `{error}` with a real status code.

| Method and path | Role | Body | Returns |
| --- | --- | --- | --- |
| `POST /api/auth/login` | open | `{email, password}` | `{user}` + session cookie; 401 on bad password |
| `POST /api/auth/logout` | any | – | clears cookie |
| `GET /api/auth/me` | any | – | `{user}` or 401 |
| `GET /api/health` | open | – | `{ok}` |
| `GET /api/site` | viewer | – | site config |
| `GET /api/model` | viewer | – | the buyer model: line, error bands, scored deliveries, style input, model_rev |
| `POST /api/model` | admin | `{card:{label, scored, client, share}}`, `{remove: label}` or `{style: points or null, from?}` | before / after; re-fits the line for every submission; 400 if the fit is refused |
| `GET /api/usage` | viewer | – | distinct hours, deliveries, daily, per submission |
| `GET /api/subs` | viewer | – | submissions with latest run, score, counts; used folders; host |
| `POST /api/subs` | admin | `{name, sources:[{bucket, prefixes[]}]}` | `{slug}`; 409 if host off; queues the first run |
| `GET /api/buckets/<b>/folders` | admin | – | folders with videos and hours estimate, and where each is used; 409 if host off |
| `GET /api/subs/<slug>/report` | viewer | – | report payload, ETag `"<slug>-v<version>-m<model_rev>"`, 304 on match; `{ready:false}` before the first run |
| `GET /api/subs/<slug>/status` | viewer | – | state, stage, pct, counts, version, pending, host, failures (videos the last run could not read) |
| `POST /api/subs/<slug>/update` | ops | `{check:true}` or `{}` | check: pending counts; update: queues a run. 409 `host_off` if the host is off |
| `GET /api/subs/<slug>/leads` | viewer | – | decisions, submissions, carried, changes, rescore, selection, summary |
| `POST /api/subs/<slug>/selection` | planner | `{ids[], from}` | saved selection (unknown ids dropped) |
| `POST /api/subs/<slug>/submitted` | ops | `{ids, name}` or `{undo: n}` | matched, already, unknown, now on hold |
| `POST /api/subs/<slug>/rescore` | ops | `{ids}` | queued, unknown count |
| `POST /api/subs/<slug>/mapping` | ops | `{rows:[{old, lead, uuid}]}` | mapped, in_set |
| `GET /api/subs/<slug>/combo?mask&k` | viewer | – | scene / rank / pr arrays + stats for a custom mask (400 if k > things ticked) |
| `GET /api/subs/<slug>/episodes/<id>` | viewer | – | full episode + up to 8 look-alikes with `same[6]` and `prk[6]` |
| `GET /api/subs/<slug>/scenes/<id>?k` | viewer | – | closest other scenes with P(repeat) |
| `GET /api/host`, `POST /api/host/{start,hold,stop}` | viewer / admin | start: `{slug?, check?}`; hold: `{hours}` | host state |
| `POST /api/t` | any | `{event, props}` | 204 (analytics) |

Lead ids are accepted in any of these forms: lead id, `lead_id_<id>`, episode id, uuid, `episode_uuid_<uuid>`, or an old id of a carried lead.

### 4.6 Pages

| Route | What it shows and does |
| --- | --- |
| `/login` | Email and password |
| `/` | Distinct hours card, scoring host card (start / keep on 4 h / turn off), submission cards (score, episodes, hours, new vs processed before, run state), new submission form (name, bucket, list folders, tick, create) |
| `/usage` | Distinct hours, approved allowance, cumulative chart, per submission, by day |
| `/s/<slug>` (Overview) | Pool / scope banners, update card, hero (buyer score ± band, or /10 for a custom mask), rule picker, hours-left chart, targets table, set cards (largest scenes, filmed-how-often, version, environments, quality flags), diverse batches with CSV (whole set only) |
| `/s/<slug>/plan?t=` | Target chips, remove-N-leads and add-H-hours cards, CSV, "Use this plan as the selection", where the repeats are, paged removal list, caps and pull table, what to add |
| `/s/<slug>/select` | 11 filters + search, quick picks (everything, longest per scene, within caps, from plan, clear), best-hours and hard-share pickers, paste ids, upload CSV template with preview, bulk tick, paged lead table; sticky scorecard panel (overall /100 with delta vs pool, 10 area bars with pool markers, difficulty mix, L1 caps), set scope, CSV |
| `/s/<slug>/leads` | Tiles (pool, submitted, evaluated before, rescore queue) with CSVs, record a submission (paste or upload, confirm), history with undo, carried leads, mapping upload, difficulty check and relabel CSV, change log, rescore input |
| `/s/<slug>/categories` | Per dimension (L1, L2, L3, skill, job, difficulty): episodes, share, target, vs target, cap and pull, hours, repeats |
| `/s/<slug>/scenes`, `/scenes/<id>` | Scene list; scene page with what it looks like, closest other scenes (paired tiles, P(repeat), per-thing chips), episodes with "in batches up to" |
| `/s/<slug>/episodes`, `/episodes/<id>` | AND search; episode page with the six things, scene, probable repeat, batch chips, look-alikes, details, quality |
| `/s/<slug>/quality` | Flagged episodes with filter chips |
| `/s/<slug>/method` | How it is scored, ground-truth table with each miss, version history, limits. Admins: add a scored delivery (share typed or taken from a recorded submission, with a preview of the new line), remove one, enter or clear the measured style score |

The mock has no stills or video, so `Thumb` draws a colour tile hashed from the workspace and work kind (look-alikes look alike).

### 4.7 CSV exports

| Export | Columns (main ones) |
| --- | --- |
| /10 batch | lead_id, episode_uuid, episode_id, lead_status, hours, scene, scene_name, task_id, environment_l1..l3, skill_group, job_family, difficulty, difficulty_buyer_grading, operator_id, quality_flags, probable_repeat_of |
| Plan | action (remove rows first), lead_id, episode_uuid, episode_id, hours, scene, keep_instead, lead_status, labels, operator_id |
| Selection / upload template | lead_id, include (yes/no), status, episodes, episode_uuids, episode_ids, minutes, labels, operator, scene, episodes_in_scene, repeat_status |
| Leads by status | lead_id, status, evaluated_before_in, matched_by, old_episode_ids, episodes, uuids, minutes, labels, operator |
| Difficulty relabel | lead_id, episode_uuids, your_difficulty, footage_difficulty, what_makes_it_hard, labels, minutes, operator |

Upload parsing: an include column named `include`, `ticked`, `selected`, `keep` or `submit` (yes = yes / y / true / 1 / include / keep) sets each row; otherwise the file is a plain id list that ticks only those.

---

## 5. Running it

```bash
cp .env.example .env            # DATABASE_URL, AUTH_SECRET (32+ chars)
createdb reports
npm install
npm run db:migrate
npm run db:seed                 # 2 submissions, ~3,100 episodes, 4 users, one recorded submission
npm run dev                     # http://localhost:3000
npm run worker                  # second terminal
```

Users: `viewer@example.com / viewer123`, `planner@… / planner123`, `ops@… / ops123`, `admin@… / admin123`.

Env vars: `DATABASE_URL`, `AUTH_SECRET`, `HOST_BOOT_SECONDS`, `HOST_STOP_SECONDS`, `HOST_IDLE_MINUTES`, `STAGE_DELAY_MS`, `ALLOWANCE_HOURS`, `SEED_EPISODES`, optional `SITE`, `SITE_NAME`, `HOST_TYPE`. Real pipeline: `PIPELINE`, `STORAGE*`, `VISION_*`, `EMBED_*` and tuning knobs, all listed in `docs/PIPELINE.md`.

After pulling a change to grouping or ranking, run `npm run regroup` to recompute scenes and batches for existing submissions without a pipeline run.

Seeded data: bucket `awign-ots` with folders `batch-oct-21`, `batch-oct-28`, `batch-nov-10`; bucket `awign-pilot` with `pilot` (300 videos). Submissions `october-batches` and `lead-pool` (overlapping, so "processed before" and "evaluated before" have data). 250 leads of `lead-pool` are recorded as submitted.

Simulate new video: `npm run mock:upload -- awign-ots batch-nov-10 120`, then "Check for new video" and "Update report" on the Overview.

---

## 6. Testing

| Layer | Command | What it proves |
| --- | --- | --- |
| Unit (44 tests) | `npm test` | Every formula against the PRD numbers; the line re-fit reproduces a, b, 4.7 and 6.0; the new ranking keeps at least as many hours as the old at every target; bucketed grouping equals pairwise grouping; storage listing, ffmpeg stills and quality on generated clips, vision JSON parsing, vocabulary and pair model (ffmpeg tests skip if ffmpeg is missing). Formulas: buyer line reproduces the fitted points; internal score 10 / 5 / 2; plans reach target and h_add solves (K + h) / (T + h) = s; kept hand-over when a lead holds a scene's longest; difficulty 20 × e^(−0.691) at 50% easy; overall = 100 × points / 170; pull-to-cap; Poisson-binomial; pickers; scene nesting |
| API (17 tests) | `createdb reports_test` once, then `npm run test:api:full` | Resets and seeds `reports_test` (600 episodes), builds, starts on port 3100, runs tests, stops. Auth 401/redirect, role 403s, ETag 304, browser formulas reproduce the published score, rule nesting, combo, look-alikes, record and undo, uuid lead names, shared selection, full update cycle (40 new → check → update → version +1 → rescore consumed), host-off 409, admin creates a submission, distinct hours counted once, buyer-model change (roles, re-fit for all submissions, ETag, undo), measured style score, re-scored leads keep their first version |
| UI smoke | Playwright against `next start` | Every page renders with no console errors or 404s; rule and mask changes; best-hours pick; plan → selection; in-page links stay inside `/s/<slug>/`; ops records a submission |
| CI | `.github/workflows/ci.yml` | Typecheck, unit, build, API tests on Postgres 16 |

`TESTING.md` has an 11-step manual walkthrough.

---

## 7. Gotchas already hit (do not repeat)

1. **TypeScript 7 with Next 15:** `@/` imports fail to resolve. Pin `typescript@5`.
2. **Vitest reserves `BASE_URL`:** the API tests use `API_BASE`.
3. **Stale servers:** `npx next start &` leaves the real server running after `kill`. Start with `node node_modules/next/dist/bin/next start` so the PID is the server, and check the port is free first.
4. **Weak mock hash:** a 100,000-value hash caused UUID collisions. IDs now use SHA-1.
5. **Relative links:** from `/s/<slug>` (no trailing slash), `href="plan"` resolves to `/s/plan`. Always build links with `useU()`.
6. **Scripts outside Next** do not load `.env` by themselves; `lib/db.ts` calls `process.loadEnvFile('.env')` when `DATABASE_URL` is missing.
7. **x264 is lossy even on a still picture:** two clips of the same image do not decode to identical frames. The sample-bucket clips are encoded with `-qp 0` so the stand-in model server (which keys on image bytes) sees repeats as repeats.
8. **`npm run db:seed` with `PIPELINE=real`** seeds users only; the demo submissions are mock data.

---

## 7b. Where the hosting work stopped (17 Dec 2026)

- **Decision:** host on Achin's own CPU machine (reached by SSH), free. Not Render, not Cloudflare.
- **Why not Render:** it asks for a credit card before it creates a Blueprint. The Blueprint (`render.yaml`, free plans) stays in the repo, unused.
- **Why not Cloudflare:** Containers can run the Docker image, but they need the Workers Paid plan, and the app needs an outside Postgres.
- **Next action:** on the machine, clone branch `score-calculator-updates`, then run `bash scripts/setup-vm.sh`. It asks for the admin email and password, writes `.env`, builds and starts with Docker Compose. Then open port 3000 (VS Code forwards it, or `ssh -L 3000:localhost:3000`).
- **Not yet done:** the Docker image has never been built. If the build fails, read `docker compose logs app` and fix the Dockerfile or `scripts/start.sh`.
- **After it runs:** walk through the test steps in the setup page (Lead pool, Plan, Select, Leads, How we scored it, new submission from `awign-pilot` / `pilot`).
- **Open questions for Achin:** merge the branch into `main`? Where do Awign's own labels live? Which vision model for the first real run? Build the stereo calibration check (Sampson error, corrected intrinsics and extrinsics)?

## 8. Done since the first handoff, and what is left

Done on branch `score-calculator-updates` (10 Dec 2026): rename to Score Calculator; push to GitHub; real pipeline adapter (was item 2, except the parts listed below); better removal ranking (was item 7); buyer-line re-fit and style input (was item 8); linear-time grouping (part of item 6).

Left, in suggested order:

0. **Deploy it.** The Docker image and the Render Blueprint are written but have never been built (no Docker Hub access where they were written); `scripts/start.sh` itself is tested. First deploy: watch the build log, then sign in with the admin from the environment.
1. **Run the real pipeline on real video.** Nothing here has touched Awign's bucket or a real vision model: it was verified end to end on a local sample bucket with a stand-in model server. First real run: a small folder, `PIPELINE_CONCURRENCY=2`, read the cards it writes, then follow the calibration table in `docs/PIPELINE.md` (difficulty rubric, `VOCAB_SIM`, pair model, quality thresholds).
2. **Re-fit the buyer line on this pipeline's own shares.** Process the six scored deliveries, record each as a submission, and re-enter them on the Method page. Until then a /40 from the real pipeline is not the buyer's scale.
3. **Confirm where Awign's labels come from.** The adapter reads `metadata.json` per lead or episode; if labels live elsewhere (a sheet, an API), write a small exporter or change `readMeta` in `lib/pipeline/real/index.ts`.
4. **Real host.** Replace `startHost` / `stopHost` in `lib/host.ts` with the provider's start / stop calls (EC2, or E2E's API); keep the states. Run the worker on the box. If the vision model is an API, no GPU host is needed and the host can become a plain worker VM.
5. **Video and stills.** Serve video through a signed-URL route (`/v/<slug>/<id>` in the original) and real thumbnails (the pipeline already extracts stills; save one per episode); replace `Thumb`.
6. **Pipeline toggle** (v1 / v2 / hard-only) and the **segments switch** (count segments of one recording once per scene), both described in the PRD §4.
7. **Scale in the browser.** At 30k+ episodes: move `removalSeq`, `plan`, `scorecard` and `bestHours` into a Web Worker; consider a columnar report payload. (Server-side grouping is already fast.)
8. **Show failed videos in the UI.** They are in the run message and the status API; a list on the Overview would help ops.

## 9. Conventions

- Plain, short UI copy; numbers with units; no jargon on screen ("scene", "repeat", "lead", "pool").
- Every number a user sees must be reproducible from a CSV download.
- Writes always go through `route(minRole, …, auditName)` so they are role-checked and logged.
- Keep `lib/scoring/core.ts` pure (no DOM, no DB) so it stays testable and usable on both sides.
- Add a unit test for any formula change and an API test for any new endpoint.
- Buyer-model changes go through `lib/model.ts` so every submission and the report cache stay in step.
- Never let a signed URL reach the database, a log or the screen (`video.ts` strips it from ffmpeg errors).
