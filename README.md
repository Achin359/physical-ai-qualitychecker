# Score Calculator

Score Calculator (earlier called Dataset Reports) is a rebuild of the Formant × Awign dataset-reports platform from its PRD. It scores egocentric video submissions for visual diversity on the buyer's 40-point scale, plans which leads to drop or add to hit a target, scores any selection on the buyer's full 100-point scorecard, and keeps the per-lead submission ledger.

It is written fresh from the PRD, not copied from Formant's code. The GPU pipeline is replaced by a **mock pipeline** that generates realistic, deterministic data; everything downstream of it (grouping into scenes, scores, plans, the ledger) is real code.

## Quick start

Needs Node 20+ and Postgres 14+.

```bash
cp .env.example .env            # set DATABASE_URL and AUTH_SECRET
createdb reports                # or: psql -c "create database reports"
npm install
npm run db:migrate
npm run db:seed                 # 2 submissions, ~3,100 episodes, 4 users
npm run dev                     # http://localhost:3000
npm run worker                  # second terminal: runs pipeline updates
```

Sign in as any of these (the role decides what you can change):

| User | Password | Role | Can |
| --- | --- | --- | --- |
| viewer@example.com | viewer123 | viewer | Read every page |
| planner@example.com | planner123 | planner | + save the shared selection |
| ops@example.com | ops123 | ops | + record submissions, rescore, mappings, run updates |
| admin@example.com | admin123 | admin | + create submissions, start / hold / stop the scoring host |

## What's where

| Path | What |
| --- | --- |
| `lib/scoring/core.ts` | Every formula in PRD §5: hours-kept share, buyer line, removal plans, scorecard, repeat probability, caps, best-hours picker |
| `lib/scoring/cluster.ts` | Grouping episodes into scenes per rule k and set of things; removal ranks; /10 batch menu |
| `lib/pipeline/mock.ts` | Mock pipeline: synthetic episodes per bucket folder (swap for a real adapter) |
| `lib/pipeline/run.ts` | A pipeline run: diff folders, process, regroup, publish a version |
| `lib/host.ts` | Scoring-host state machine (off → starting → on → idle stop) |
| `lib/ledger.ts` | Lead decisions, submissions and undo, carried leads, rescore queue, shared selection |
| `lib/report.ts` | Report payload, episode detail and look-alikes, closest scenes, custom-mask grouping, usage |
| `lib/auth.ts`, `middleware.ts` | Sessions (signed JWT cookie) and the role ladder |
| `app/api/**` | 22 route handlers (PRD §8, plus auth and health) |
| `app/**/page.tsx` | 14 pages (PRD §6) |
| `scripts/` | migrate, seed, worker, mock upload, API test runner |
| `tests/` | 25 unit tests on the formulas, 15 API integration tests |

## Changes from the original (from the PRD's risks)

- **Auth on every route**, with roles; writes are logged to `events`.
- **Slim report payload** (~1–2 MB for 3k episodes, cached by ETag per version) instead of a 44 MB file; long fields load per episode.
- **Custom sets of things are grouped on the server on demand** instead of precomputed combo files.
- **No fake scoring delay**: the Select scorecard updates as you tick.
- **Absolute links, keyboard-reachable table rows, no `window.confirm` on page load.**

Not in this build: the v1 / v2 / hard-only pipeline toggle, the segments switch, video playback (the mock has no files), the Ego-Exo4D truth card.

## Going to real data

Replace `lib/pipeline/mock.ts` with an adapter that lists the real bucket (S3 / R2), extracts keyframes, embeds them, and asks a vision model for the six things. It must return the same `MockEpisode` shape, including `things` (category ids per thing). Replace `sameProb` in `cluster.ts` with your pairwise model. Replace `startHost` / `stopHost` in `lib/host.ts` with EC2 calls. Nothing else changes.

See [TESTING.md](TESTING.md) for how to test it.
