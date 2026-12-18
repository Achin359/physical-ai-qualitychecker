# Changes on `split-backend-frontend`

Branch: `split-backend-frontend` (from `main`) · Date: 18 Dec 2026

## In one line

The app is now two services. The **API** (`server/`) holds the database, sign-in, every formula and the pipeline. The **web app** (`web/`) only shows pages. The browser no longer receives the scoring model, only finished numbers.

## Why

The original Formant site sends every formula to the browser and computes the scores there. That means anyone who can sign in can copy the model. After this change the browser receives only results: scores, lists and scene groupings.

## What changed

### 1. New layout

| Folder | What it holds | Who can see the code |
| --- | --- | --- |
| `server/` | Postgres, sign-in and roles, every formula, model versions, pipeline and worker, CSV exports. Built with Hono on port 4000 | Only whoever runs the server |
| `web/` | The 14 pages (Next.js). Requests to `/api/*` are passed through to the API | Anyone who opens the site |
| `shared/` | Number formatting and the shapes of API responses. No formulas | Both |

Where the files went:

- `lib/*` moved to `server/src/*`.
- `scripts/*` moved to `server/scripts/*`.
- `tests/*` moved to `server/tests/*`.
- `db/migrations/*` moved to `server/db/migrations/*`.
- `app/`, `components/` and `middleware.ts` moved to `web/`.
- The 23 Next.js API route files (`app/api/**`) were removed. They are replaced by one API app in `server/src/app.ts`.
- `server/src/views/` builds what each page shows: overview, plan, categories, scenes, episodes, quality, select, leads, method and CSV exports.
- `server/src/state.ts` caches one submission's numbers for each set of view settings. The cache is rebuilt when the report, the model or the ledger changes.
- The root `package.json` was removed. `server/` and `web/` each have their own package and lockfile.

### 2. Formulas are kept out of the browser

- `web/scripts/check-no-formulas.mjs` (`npm run check:no-formulas`) fails the web build if a line coefficient or a scoring function name ends up in the browser bundle.
- The Method page shows the buyer line and the ground-truth shares to admins only.

### 3. Model versions

Migration `003_model_versions.sql` adds a `model_versions` table. The active version is stored in `settings.active_model`.

| Version | Fitted on | Held-out error | Status |
| --- | --- | --- | --- |
| Formant v1 | 6 deliveries | ± 6.0 | Kept for reference |
| **Formant v2** | 7 deliveries (adds the 21–22 Oct submission) | ± 12.9 | **In use**. This is the line the Formant site uses today |
| Formant hard-only | 6 deliveries, hard work only | ± 11.0 | Shown alongside the others. Cannot be made active |
| Ours v1, v2, … | Starts as a copy of Formant v1 | – | Adding a scored card on the Method page fits the next version |

The Overview shows the score under every version side by side, with each version's error bar.

### 4. Deployment and CI

- **Docker Compose** now runs three containers: `db`, `api` (port 4000, private) and `web` (port 3000, the only published port). Each has a health check and restarts on failure.
- **Render Blueprint** now creates a private API service (`pserv`, starter plan, because private services are not on the free plan), the web service (free plan) and the database.
- **CI** runs two jobs. The `api` job runs typecheck, unit tests and the API tests against Postgres. The `web` job runs typecheck, `next build` and the no-formulas check.
- `.env.example` adds the optional `VISION_REASONING_EFFORT` setting (skip thinking on Gemini models).
- `setup-vm.sh` moved to the repo root.

### 5. Other

- New `server/scripts/import-leads.ts` imports lead decisions.
- `README.md`, `HANDOFF.md`, `TESTING.md`, `docs/DEPLOY.md` and `docs/PIPELINE.md` were updated for the new layout.

## How to run it

```bash
cp .env.example .env              # set AUTH_SECRET, plus ADMIN_EMAIL/ADMIN_PASSWORD or DEMO_USERS=1
docker compose up -d --build      # http://localhost:3000
```

To run without Docker, see the Quick start in `README.md`. It uses three terminals: the API, the worker and the web app.

## Tests

The API has 44 unit tests and 18 API tests. The web app is checked by typecheck, the build and the no-formulas check.

## What reviewers should check

- The two services work together through Compose (`web` passes `/api/*` through to `api:4000`).
- The browser bundle contains no scoring constants: run `cd web && npm run build && npm run check:no-formulas`.
- Migration 003 runs cleanly on an existing database.
- The Render Blueprint deploys. The API now needs a paid `starter` plan.
