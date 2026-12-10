# Handoff: Score Calculator (Formant × Awign dataset reports rebuild)

You are picking up a project mid-flight. This file is self-contained: it explains what the product is, every formula it uses, how the rebuild is structured, how to run and test it, and what is left to do. Read it end to end before changing code.

**Owner:** Achin Gupta, Director of Product at Awign. Awign collects egocentric (first-person, head-camera) video of manual work and delivers it to a buyer as robot-learning training data.
**State as of 10 Dec 2026:** a working rebuild exists (Next.js + Postgres). 25 unit tests and 15 API integration tests pass. The code ships as `dataset-reports.zip` (a git bundle with history is inside). It is not on GitHub yet.

---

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

The pipeline ranks every repeat for removal. **The rebuild's ranking is a greedy approximation:** always take a repeat from the currently largest scene, shortest first. Each scene's longest episode is never removed and gets rank = number of repeats. For each target t = 1 to 10, `cut` is the number of steps until the score reaches t. An episode is in the t/10 batch when `rank ≥ cut`. Batches are nested.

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
| Style quality | 40 | 27.1 (constant) | Estimate |

```
Overall = 100 × Σ area points / 170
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
- **Mock pipeline:** the GPU pipeline is replaced by a deterministic generator. Everything downstream (grouping, scores, plans, ledger) is real code. The seeded data scores about 20 / 40 at rule 3, close to the real 19.7.
- **Improvements over the original:** auth and roles on every route, with writes logged to `events`; a slim report payload (about 1 to 2 MB for 3k episodes, ETag per version) instead of 44 MB, with long fields fetched per episode; custom masks grouped on the server on demand (cached) instead of precomputed combo files; no fake scoring delay; absolute in-page links; keyboard-reachable table rows.

### 4.2 File map

| Path | What |
| --- | --- |
| `lib/scoring/types.ts` | Episode, RuleStats, BuyerConfig, Formulas, Ledger types; `DEFAULT_FORMULAS` |
| `lib/scoring/core.ts` | Every formula in §3, scene grouping and naming, display helpers |
| `lib/scoring/cluster.ts` | `clusterRule` (union-find within blocks), `rankAndStats` (removal ranks, menu, curve), `probableRepeats`, `sameProb` (mock pairwise model), `groupAll` |
| `lib/scoring/overview.ts` | Re-exports core plus the "Everything" batch row |
| `lib/config.ts` | `DEFAULT_BUYER_CONFIG`: line, formulas, golden targets, caps, ground truth (trimmed to the mock taxonomy) |
| `lib/pipeline/mock.ts` | Mock adapter: `generateFolder(bucket, prefix, videos)` → episodes with labels, six things, cards, quality, footage grade |
| `lib/pipeline/run.ts` | `pendingFor` (folder check), `processRun` (stages, diff, insert/delete, regroup, carried detection, version) |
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
| `app/api/**/route.ts` | 22 route handlers (§4.5) |
| `db/migrations/001_init.sql` | Schema (§4.3) |
| `scripts/` | `migrate.ts`, `seed.ts`, `worker.ts`, `mock-upload.ts`, `test-api.sh` |
| `tests/scoring.test.ts`, `tests/api.test.ts` | 25 unit tests, 15 API tests |
| `.github/workflows/ci.yml` | Typecheck, unit tests, build, API tests on Postgres 16 |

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

Lead status rule: `submitted` or `hold` from `lead_decisions`; a lead with no decision but in `carried` is `hold`; otherwise `new`.

### 4.4 Pipeline, worker and host

- **Worker** (`npm run worker`): every second it ticks the host state machine; when the host is on it takes the oldest queued update run and calls `processRun`.
- **`processRun`:** generate the expected episodes from the submission's folders, diff against the DB (new / gone), log removed leads, insert new episodes, consume the rescore queue, regroup everything (k = 1 to 6, block = L2), detect carried leads (same uuid already in another submission), write a version row with the buyer score, bump `submissions.version`. Stage delay is `STAGE_DELAY_MS`.
- **Grouping** (`clusterRule`): within each L2 block, union two episodes when fewer than k of the counted things differ; scenes are connected components (chaining is possible, as in the original).
- **Mock data:** archetypes per bucket (place + workflow, Zipf-weighted so some are filmed often); each thing perturbed with probability 0.12 to 0.32 per thing; segments of a lead share most things. IDs are SHA-1 based. (An earlier weak hash produced UUID collisions; do not go back to it.)
- **Host:** `HOST_BOOT_SECONDS` (15), `HOST_STOP_SECONDS` (5), `HOST_IDLE_MINUTES` (10). Start with a slug queues an update that runs once the host is up. Stop is refused while a run is in progress.

### 4.5 API

All JSON, `cache: no-store`. Errors return `{error}` with a real status code.

| Method and path | Role | Body | Returns |
| --- | --- | --- | --- |
| `POST /api/auth/login` | open | `{email, password}` | `{user}` + session cookie; 401 on bad password |
| `POST /api/auth/logout` | any | – | clears cookie |
| `GET /api/auth/me` | any | – | `{user}` or 401 |
| `GET /api/health` | open | – | `{ok}` |
| `GET /api/site` | viewer | – | site config |
| `GET /api/usage` | viewer | – | distinct hours, deliveries, daily, per submission |
| `GET /api/subs` | viewer | – | submissions with latest run, score, counts; used folders; host |
| `POST /api/subs` | admin | `{name, sources:[{bucket, prefixes[]}]}` | `{slug}`; 409 if host off; queues the first run |
| `GET /api/buckets/<b>/folders` | admin | – | folders with videos and hours estimate, and where each is used; 409 if host off |
| `GET /api/subs/<slug>/report` | viewer | – | report payload, ETag `"<slug>-v<version>"`, 304 on match; `{ready:false}` before the first run |
| `GET /api/subs/<slug>/status` | viewer | – | state, stage, pct, counts, version, pending, host |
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
| `/s/<slug>/method` | How it is scored, ground-truth table, version history, limits |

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

Env vars: `DATABASE_URL`, `AUTH_SECRET`, `HOST_BOOT_SECONDS`, `HOST_STOP_SECONDS`, `HOST_IDLE_MINUTES`, `STAGE_DELAY_MS`, `ALLOWANCE_HOURS`, `SEED_EPISODES`, optional `SITE`, `SITE_NAME`, `HOST_TYPE`.

Seeded data: bucket `awign-ots` with folders `batch-oct-21`, `batch-oct-28`, `batch-nov-10`; bucket `awign-pilot` with `pilot` (300 videos). Submissions `october-batches` and `lead-pool` (overlapping, so "processed before" and "evaluated before" have data). 250 leads of `lead-pool` are recorded as submitted.

Simulate new video: `npm run mock:upload -- awign-ots batch-nov-10 120`, then "Check for new video" and "Update report" on the Overview.

---

## 6. Testing

| Layer | Command | What it proves |
| --- | --- | --- |
| Unit (25 tests) | `npm test` | Every formula against the PRD numbers: buyer line reproduces the fitted points; internal score 10 / 5 / 2; plans reach target and h_add solves (K + h) / (T + h) = s; kept hand-over when a lead holds a scene's longest; difficulty 20 × e^(−0.691) at 50% easy; overall = 100 × points / 170; pull-to-cap; Poisson-binomial; pickers; scene nesting |
| API (15 tests) | `createdb reports_test` once, then `npm run test:api:full` | Resets and seeds `reports_test` (600 episodes), builds, starts on port 3100, runs tests, stops. Auth 401/redirect, role 403s, ETag 304, browser formulas reproduce the published score, rule nesting, combo, look-alikes, record and undo, uuid lead names, shared selection, full update cycle (40 new → check → update → version +1 → rescore consumed), host-off 409, admin creates a submission, distinct hours counted once |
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

---

## 8. Not done yet, in suggested order

1. **Push to GitHub.** Achin creates an empty repo and connects GitHub; then push the bundle (`git clone dataset-reports.bundle`) to it.
2. **Real pipeline adapter.** Replace `lib/pipeline/mock.ts` with: list the real bucket (S3 or R2; folders `lead_id_<id>/episode_uuid_<uuid>/stereo.mp4`), extract keyframes, embed, ask a vision model for the six things as category ids, grade difficulty from the footage, compute quality stats. Return the same episode shape including `things`. Replace `sameProb` in `cluster.ts` with a trained pairwise model, and use embedding nearest-neighbours instead of L2 blocks for candidate pairs at scale.
3. **Real host.** Replace `startHost` / `stopHost` in `lib/host.ts` with EC2 StartInstances / StopInstances; keep the states. Run the worker on the box.
4. **Video and stills.** Serve video through a signed-URL route (`/v/<slug>/<id>` in the original) and real thumbnail sprites; replace `Thumb`.
5. **Pipeline toggle** (v1 / v2 / hard-only) and the **segments switch** (count segments of one recording once per scene), both described in the PRD §4.
6. **Scale.** At 30k+ episodes: move `removalSeq`, `plan`, `scorecard` and `bestHours` into a Web Worker; consider a columnar report payload.
7. **Better removal ranking.** The /10 batch ranking is greedy by largest scene; the original removes "where they cost the fewest hours for the score they buy".
8. **Model upkeep.** Re-fit the buyer line (a, b) when a new scored card arrives; replace the style constant with a measured input, or label the overall as excluding style.

---

## 9. Conventions

- Plain, short UI copy; numbers with units; no jargon on screen ("scene", "repeat", "lead", "pool").
- Every number a user sees must be reproducible from a CSV download.
- Writes always go through `route(minRole, …, auditName)` so they are role-checked and logged.
- Keep `lib/scoring/core.ts` pure (no DOM, no DB) so it stays testable and usable on both sides.
- Add a unit test for any formula change and an API test for any new endpoint.
