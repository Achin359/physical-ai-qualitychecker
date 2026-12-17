# Deploying Score Calculator

One image runs everything: `scripts/start.sh` applies migrations, does first-boot setup, starts the worker and then the web server. It needs a Postgres database and these values:

| Variable | Meaning |
| --- | --- |
| `DATABASE_URL` | Postgres connection string |
| `AUTH_SECRET` | Random string, 32+ characters. Signs the session cookie; the app will not start without it |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Created as the first admin when there are no users. Password 10+ characters |
| `DEMO_USERS=1` | Instead of the above: the four demo users with well-known passwords. Local use only |
| `DEMO_DATA=1` | Adds the two demo submissions (mock data) when there are none |
| `RUN_WORKER=0` | Leave the worker out of this container (run `npm run worker` as its own service) |
| `PORT` | Port the web server listens on (default 3000) |

More users: `npm run user:create -- <email> <viewer|planner|ops|admin> <password> [name]` (inside the container: `docker compose exec app npm run user:create -- …`).

## Hosted (Render)

`render.yaml` is a Blueprint: a Postgres database and one Docker web service. In Render: New → Blueprint → connect this repo → pick the branch → enter `ADMIN_EMAIL` and `ADMIN_PASSWORD` when asked → Apply. `AUTH_SECRET` is generated. The service URL is your link. The Blueprint starts on Render's free plans: the web service sleeps when idle (the first visit after that is slow) and the free database is deleted after 30 days. For daily use, change both `plan:` lines in `render.yaml` to `starter` and `basic-256mb`. Any other host that builds a Dockerfile and offers Postgres works the same way with the variables above.

## Do it yourself (Docker Compose)

Shortest way: `bash scripts/setup-vm.sh`. It asks for the admin email and password, writes `.env` with a random secret, then builds and starts everything. The manual steps are:

```bash
cp .env.example .env        # set AUTH_SECRET, and ADMIN_EMAIL + ADMIN_PASSWORD (or DEMO_USERS=1)
docker compose up -d --build
docker compose logs -f app  # wait for "Ready"
```

Open `http://localhost:3000`. From a laptop, reach a remote machine without opening any port: `ssh -L 3000:localhost:3000 <user>@<machine>`, then open `http://localhost:3000`. Data lives in the `dbdata` volume. Update with `git pull && docker compose up -d --build`. On a VM, put it behind HTTPS (a reverse proxy such as Caddy) before sharing the address; over plain http the session cookie is not marked secure.

## Real pipeline

Add the `PIPELINE=real`, `STORAGE_*`, `VISION_*` and `EMBED_*` values from [PIPELINE.md](PIPELINE.md) to the same environment. The image already includes ffmpeg.

## Checked and not checked

The start script was run end to end against a fresh database (migrations, first admin, demo data, worker, sign-in over http and behind an https proxy header). The Docker image build and the Render Blueprint have not been run: the build machine used had no access to Docker Hub.
