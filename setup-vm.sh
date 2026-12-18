#!/usr/bin/env bash
# One-step setup on your own machine (a VM you reach by SSH, or a laptop).
# It writes .env (a random signing secret, your admin email and password), then builds and starts the app with Docker.
#   bash scripts/setup-vm.sh            # ask for the admin, build, start
#   bash scripts/setup-vm.sh --no-start # only write .env
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "${1:-}" != "--no-start" ]; then
  command -v docker >/dev/null || { echo "Docker is not installed. Install it first: https://docs.docker.com/engine/install/" >&2; exit 1; }
  docker compose version >/dev/null 2>&1 || { echo "The Docker Compose plugin is missing. Install the package docker-compose-plugin." >&2; exit 1; }
fi

if [ -f .env ]; then
  echo ".env already exists. I will keep it."
else
  read -r -p "Admin email: " ADMIN_EMAIL
  while :; do
    read -r -s -p "Admin password (10 or more characters): " ADMIN_PASSWORD; echo
    [ "${#ADMIN_PASSWORD}" -ge 10 ] && break
    echo "Too short. Try again."
  done
  SECRET="$(head -c 48 /dev/urandom | base64 | tr -d '\n/+=' | cut -c1-48)"
  umask 077
  {
    echo "AUTH_SECRET=$SECRET"
    echo "ADMIN_EMAIL=$ADMIN_EMAIL"
    printf 'ADMIN_PASSWORD=%s\n' "$ADMIN_PASSWORD"
    echo "DEMO_DATA=1"
    echo "SEED_EPISODES=1200"
    echo "PIPELINE=mock"
  } > .env
  echo "Wrote .env (only you can read it)."
fi

[ "${1:-}" = "--no-start" ] && exit 0

docker compose up -d --build
echo
echo "Started. The first start scores the demo data, so wait about one minute."
echo "Watch the log:   docker compose logs -f api     (ready when it shows: api: listening on 4000)"
echo "Open:            http://localhost:${PORT:-3000}"
echo "From a laptop:   ssh -L 3000:localhost:${PORT:-3000} <user>@<this-machine>   then open http://localhost:3000"
