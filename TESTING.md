# Testing

There are three layers: automated unit tests on the formulas, automated API tests against a real server and database, and a manual walkthrough of the UI. CI runs the first two on every push.

## 1. Unit tests: the formulas (seconds)

```bash
cd server && npm test
```

25 tests in `tests/scoring.test.ts`. They pin every formula to the PRD:

- The buyer line reproduces the fitted points from the live config (share 0.4233 → 19.8 / 40, share 0.4406 → 21.3).
- The internal score is 10 for no repeats, 5 for every scene twice, 2 for five times.
- Plans reach their target, and the "add hours" figure satisfies (K + h) / (T + h) = s exactly.
- Removing a lead that held a scene's longest episode hands "kept" to the next longest.
- Difficulty: 100% hard scores 20; 50% easy against a 0% bar scores 20 × e^(−0.691).
- Overall = 100 × points / 170, with every area capped at its maximum.
- Pull-to-cap, repeat probability, best-hours picker, within-caps pick, and scene nesting across rules.

## 2. API integration tests (about 1 minute)

```bash
createdb reports_test            # once
cd server && npm run test:api:full   # starts its own API on port 3100
```

This resets and seeds `reports_test` (600 episodes), builds the app, starts it on port 3100, runs 15 tests in `tests/api.test.ts`, and stops the server. Set `TEST_DATABASE_URL` if your Postgres is elsewhere. It covers:

| Area | What is checked |
| --- | --- |
| Auth | Health is open; everything else returns 401 without a session; pages redirect to /login; wrong password is refused |
| Roles | viewer can't save a selection, planner can't record a submission, ops can't start the host or create a submission (all 403) |
| Report | Episode count matches; six rules present; ETag returns 304; the browser's formulas reproduce the score the pipeline published; scenes nest across rules |
| Custom things | A mask is grouped on demand; k larger than the things ticked is refused |
| Episode / scene | Look-alikes come back with per-thing odds; closest scenes load |
| Ledger | Recording a submission moves leads from pool to submitted and reports unknown ids; undo restores it exactly; uuids work as lead names; the shared selection drops unknown ids and records who saved it |
| Update cycle | 40 new videos in the bucket → check finds exactly 40 → update queues → run publishes version +1 → rescore queue is consumed |
| Host | Updates are refused (409) while the host is off; an admin can start it |
| New submission | An admin lists a bucket, creates a submission, and its first run publishes a 300-episode report |
| Usage | Distinct hours count each file once across overlapping submissions |

## 3. Manual walkthrough (15 minutes)

Start the app and the worker (README quick start), then:

1. **Sign in** as `viewer@example.com`. Open *Lead pool (all folders)*. The Overview shows about 20 / 40 and a pool banner (250 leads were submitted by the seed).
2. **Rule picker.** Click 1 → the score rises and there are more scenes. Click 6 → it falls. Untick *Materials* → the hero switches to a /10 score (grouped on the server). Click *Back to the scored rule*.
3. **Plan.** Open Plan, pick 25 / 40. Check *Remove N leads* and *Or add H hours*. Download the CSV: removed rows come first.
4. **Use the plan.** Sign in as `planner@example.com`, open Plan, click *Use this plan as the selection*. Select opens with the scorecard; visual diversity reads about 25 / 40.
5. **Shared selection.** In another browser (or a private window) sign in as `viewer@example.com` and open Select. You see the same ticks and "Saved for everyone · Planner".
6. **Best hours.** On Select, set Best 200 hours for *the overall score*, click Pick. The message reports leads and hard hours; the overall score moves above the whole pool.
7. **Record a submission.** Sign in as `ops@example.com`, open Select, download the selection CSV, then on Leads paste a few lead ids and mark them submitted. Tiles update; the Overview pool shrinks; Undo restores it.
8. **New video.** In a terminal: `npm run mock:upload -- awign-ots batch-nov-10 120`. On the Overview click *Check for new video* → "120 new episodes". Click *Update report*, confirm, and watch the stages run. When it publishes, the page reloads to version 2.
9. **Host lifecycle.** As admin on Home: *Turn off now* → Shutting down → Off. On a submission, *Start the host and update* → Starting (15 s) → On → the queued update runs. Leave it idle for `HOST_IDLE_MINUTES` and it turns itself off.
10. **Create a submission.** As admin on Home: bucket `awign-pilot`, List folders, tick `pilot`, name it, Create. The waiting page turns into the report when the run finishes.
11. **Roles.** As viewer, try *Mark these leads as submitted* (disabled) or call `POST /api/host/start` with curl (403).

## Checking numbers against the PRD by hand

Every figure is reproducible from the downloaded CSVs:

- **Hours-kept share:** in the batch CSV for *Everything*, group by `scene`, sum the max `hours` per scene, divide by total hours.
- **Buyer score:** −15.4309 + 83.2992 × share, capped at 40.
- **Scorecard areas:** count labels in the selection CSV; expH = exp(−Σ p ln p).

## Useful commands

In `server/` unless noted:

```bash
npm run typecheck                 # TypeScript, no emit
npm run db:seed                   # reset demo data (SEED_EPISODES=10000 for a bigger set)
npm run mock:upload -- <bucket> <prefix> <videos>
psql "$DATABASE_URL" -c "select * from events order by id desc limit 20"   # audit log
(cd web && npx next build && npm run check:no-formulas)   # nothing secret in the browser bundle
```
