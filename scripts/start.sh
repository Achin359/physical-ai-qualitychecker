#!/usr/bin/env bash
# Starts a deployed instance in one container: migrations, first-boot setup, the worker, then the web server.
# RUN_WORKER=0 leaves the worker out (run `npm run worker` as its own service instead).
set -euo pipefail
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
node node_modules/next/dist/bin/next start -H 0.0.0.0 -p "${PORT:-3000}" &
WEB=$!
wait -n            # if either the web server or the worker stops, stop the container so the host restarts it
kill $WEB ${WORKER:-} 2>/dev/null || true
exit 1
