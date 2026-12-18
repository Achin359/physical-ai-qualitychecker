# Score Calculator

Score Calculator (earlier called Dataset Reports) is a rebuild of the Formant × Awign dataset-reports platform from its PRD. It scores egocentric video submissions for visual diversity on the buyer's 40-point scale, plans which leads to drop or add to hit a target, scores any selection on the buyer's full 100-point scorecard, and keeps the per-lead submission ledger.

It is written fresh from the PRD, not copied from Formant's code. The GPU pipeline is replaced by a **mock pipeline** that generates realistic, deterministic data; everything downstream of it (grouping into scenes, scores, plans, the ledger) is real code.

## How it is split

| Part | Folder | Does | Who can see its code |
| --- | --- | --- | --- |
| API service | `server/` | Database, sign-in and roles, every formula, the model versions, the pipeline and its worker, CSV exports | Only whoever runs the server |
| Web service | `web/` | The pages. Asks the API for finished numbers and shows them | Anyone who opens the site (it is downloaded to the browser) |
| Shared | `shared/` | Number formatting and the shapes the API returns. No formulas | Both |

The browser only ever receives results: scores, lists, scene groupings. It never gets the line, the fitting code or the grouping maths, and the web build fails if a scoring constant reaches the bundle (`npm run check:no-formulas`). The Method page shows the line and the shares behind it to admins only.

## Quick start

Needs Node 20+ and Postgres 14+, or just Docker (`docker compose up -d --build`, see [docs/DEPLOY.md](docs/DEPLOY.md)).

```bash
cp .env.example .env            # set DATABASE_URL and AUTH_SECRET
createdb reports
cd server && npm install
npm run db:migrate
npm run db:seed                 # 2 submissions, ~3,100 episodes, 4 users
npm run dev                     # API on http://localhost:4000
npm run worker                  # second terminal: runs pipeline updates
cd ../web && npm install
npm run dev                     # third terminal: pages on http://localhost:3000
```

Sign in as any of these (the role decides what you can change):

| User | Password | Role | Can |
| --- | --- | --- | --- |
| viewer@example.com | viewer123 | viewer | Read every page |
| planner@example.com | planner123 | planner | + save the shared selection |
| ops@example.com | ops123 | ops | + record submissions, rescore, mappings, run updates |
| admin@example.com | admin123 | admin | + create submissions, start / hold / stop the scoring host |

## Deploying

Hosted (Render Blueprint) or do-it-yourself (Docker Compose): see [docs/DEPLOY.md](docs/DEPLOY.md).

## What's where

| Path | What |
| --- | --- |
| `server/src/scoring/core.ts` | Every formula in PRD §5: hours-kept share, buyer line, removal plans, scorecard, repeat probability, caps, best-hours picker |
| `server/src/scoring/cluster.ts` | Grouping episodes into scenes per rule k and set of things; removal ranks; /10 batch menu |
| `server/src/model.ts` | Model versions (Formant v1, v2, hard-only, Ours v1…), the active one, line re-fits, style input |
| `server/src/state.ts` | One submission's numbers under the current view settings, cached per report version, model and ledger change |
| `server/src/views/` | What each page gets: overview, plan, categories, scenes, episodes, quality, select, leads, method, CSV exports |
| `server/src/app.ts` | The API routes (Hono) and the role ladder |
| `server/src/pipeline/` | Adapter interface, mock pipeline, real pipeline (storage, ffmpeg, vision model, pair model), a run |
| `server/src/ledger.ts`, `host.ts`, `report.ts`, `auth.ts` | Lead decisions and submissions; scoring-host state; report data and look-alikes; sessions |
| `server/db/migrations/` | Schema. `003` adds the model versions |
| `server/scripts/`, `server/tests/` | migrate, seed, worker, test runners; 44 unit tests and 18 API tests |
| `web/app/**/page.tsx` | 14 pages |
| `web/components/report.tsx` | View settings (rule, things that count, score the selection) and fetching a view |
| `web/components/ui.tsx` | Tables, cards, glossary tooltips, CSV links |
| `shared/` | Formatting and API response types |

## Model versions

The buyer's score is a line fitted on deliveries they have scored. Every version is kept:

| Version | Fitted on | Held-out error | Use |
| --- | --- | --- | --- |
| Formant v1 | 6 deliveries | ± 6.0 | The reference line before the 21–22 Oct card |
| **Formant v2** | 7 deliveries | ± 12.9 | **In use** (matches the buyer-side reference today) |
| Formant hard-only | 6 deliveries, hard work only | ± 11.0 | Shown alongside for the hard-graded part of a set |
| Ours v1, v2… | Starts as v1; each new scored card fits the next | – | Ours. Switch to it on the Method page once it beats Formant |

The Overview shows the score under every version side by side. Adding a scored card on the Method page fits a new Ours version; it takes over only if an Ours version is already in use.

## Changes from the original (from the PRD's risks)

- **Auth on every route**, with roles; writes are logged to `events`.
- **The server computes; the browser shows.** No 44 MB report file and no formulas in the browser; each page loads only what it shows.
- **Custom sets of things are grouped on the server on demand** instead of precomputed combo files.
- **Every model version is kept and compared**, with its error bar next to the score.
- **No fake scoring delay**: the Select scorecard updates as you tick.
- **Absolute links, keyboard-reachable table rows, no `window.confirm` on page load.**
- **Diverse batches drop the cheapest repeats first** (fewest hours per point of score), so every /10 batch keeps more hours than the original's greedy order.
- **The buyer line can be re-fitted from the Method page** when a new scored card arrives, and the style score can be entered instead of assumed.

Not in this build: the segments switch, video playback and real thumbnails, the Ego-Exo4D truth card.

## Going to real data

Set `PIPELINE=real` and point it at the bucket and the models; [docs/PIPELINE.md](docs/PIPELINE.md) has the settings, a way to try it locally with no credentials, what still needs calibrating, and compute cost. The real adapter lives in `server/src/pipeline/real/`. Still mocked: the scoring host (`server/src/host.ts` is a state machine, not EC2 calls) and thumbnails / video playback.

See [TESTING.md](TESTING.md) for how to test it.
