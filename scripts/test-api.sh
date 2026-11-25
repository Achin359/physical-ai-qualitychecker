#!/usr/bin/env bash
# Full API test run: fresh test database, seed, production build, start the server, run tests, stop it.
set -euo pipefail
export DATABASE_URL="${TEST_DATABASE_URL:-postgres://postgres@127.0.0.1:5432/reports_test}"
export AUTH_SECRET="${AUTH_SECRET:-test-secret-test-secret-test-secret-123}"
export SEED_EPISODES="${SEED_EPISODES:-600}" PORT="${PORT:-3100}" API_BASE="http://127.0.0.1:${PORT:-3100}"
npx tsx scripts/migrate.ts
npx tsx scripts/seed.ts
[ -d .next ] || npx next build
node node_modules/next/dist/bin/next start -p "$PORT" > /tmp/next-test.log 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
if curl -sf "$API_BASE/api/health" >/dev/null 2>&1 && ! kill -0 $SERVER 2>/dev/null; then echo "port $PORT is taken by another server"; exit 1; fi
for i in $(seq 1 60); do curl -sf "$API_BASE/api/health" >/dev/null && break; sleep 1; done
npx vitest run tests/api.test.ts
