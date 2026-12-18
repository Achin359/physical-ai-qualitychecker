#!/usr/bin/env bash
# Full API test run: fresh test database, seed, start the API service, run tests, stop it.
set -euo pipefail
cd "$(dirname "$0")/.."
export DATABASE_URL="${TEST_DATABASE_URL:-postgres://postgres@127.0.0.1:5432/reports_test}"
export AUTH_SECRET="${AUTH_SECRET:-test-secret-test-secret-test-secret-123}"
export SEED_EPISODES="${SEED_EPISODES:-600}" API_PORT="${API_PORT:-3100}" API_BASE="http://127.0.0.1:${API_PORT:-3100}"
npx tsx scripts/migrate.ts
npx tsx scripts/seed.ts
if curl -sf "$API_BASE/api/health" >/dev/null 2>&1; then echo "port $API_PORT is taken by another server"; exit 1; fi
npx tsx src/index.ts > /tmp/api-test.log 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
for i in $(seq 1 60); do curl -sf "$API_BASE/api/health" >/dev/null && break; sleep 1; done
npx vitest run tests/api.test.ts
