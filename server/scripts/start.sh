#!/usr/bin/env bash
# Starts the API service: migrations, first-boot setup, the worker, then the API.
# RUN_WORKER=0 leaves the worker out (run `npm run worker` as its own service instead).
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?Set DATABASE_URL to the Postgres connection string}"
SECRET="${AUTH_SECRET:-}"
if [ "${#SECRET}" -lt 32 ]; then echo "Set AUTH_SECRET to a random string of 32 or more characters." >&2; exit 1; fi
npx tsx scripts/migrate.ts
npx tsx scripts/bootstrap.ts
if [ "${RUN_WORKER:-1}" != "0" ]; then
  npx tsx scripts/worker.ts &
  WORKER=$!
  trap 'kill $WORKER 2>/dev/null || true' EXIT TERM INT
fi
npx tsx src/index.ts &
API=$!
wait -n            # if either the API or the worker stops, stop the container so the host restarts it
kill $API ${WORKER:-} 2>/dev/null || true
exit 1
