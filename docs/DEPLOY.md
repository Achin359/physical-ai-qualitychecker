# Deploying Score Calculator

Two services and a database:

- **API** (`server/Dockerfile`): sign-in, every score, the pipeline and its worker. `server/scripts/start.sh` applies migrations, does first-boot setup, starts the worker, then the API on port 4000. It holds the secrets and the database connection. Keep it private: only the web service needs to reach it.
- **Web** (`web/Dockerfile`): the pages only. It passes every `/api` request to the API (`API_URL`, fixed at build time), so the browser talks to one address. It holds no secrets and no scoring code; the build fails if a scoring constant reaches the browser bundle.

The API service needs a Postgres database and these values:

| Variable | Meaning |
| --- | --- |
| `DATABASE_URL` | Postgres connection string |
| `AUTH_SECRET` | Random string, 32+ characters. Signs the session cookie; the app will not start without it |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Created as the first admin when there are no users. Password 10+ characters |
| `DEMO_USERS=1` | Instead of the above: the four demo users with well-known passwords. Local use only |
| `DEMO_DATA=1` | Adds the two demo submissions (mock data) when there are none |
| `RUN_WORKER=0` | Leave the worker out of this container (run `npm run worker` in `server/` as its own service) |
| `API_PORT` | Port the API listens on (default 4000) |

The web service needs only `API_URL` at build time (default `http://api:4000`, the Compose service name) and `PORT` (default 3000).

More users: `npm run user:create -- <email> <viewer|planner|ops|admin> <password> [name]` (in `server/`; inside the container: `docker compose exec api npm run user:create -- …`).

## Hosted (Render)

`render.yaml` is a Blueprint: a Postgres database, the API as a private service and the web service. In Render: New → Blueprint → connect this repo → pick the branch → enter `ADMIN_EMAIL` and `ADMIN_PASSWORD` when asked → Apply. `AUTH_SECRET` is generated. The web service URL is your link. Private services are paid, so the API starts on `starter`; the web service and the database start free (the web service sleeps when idle and the free database is deleted after 30 days). For daily use set the web plan to `starter` and the database to `basic-256mb`. Any other host that builds a Dockerfile and offers Postgres works the same way with the variables above.

## Do it yourself (Docker Compose)

Shortest way: `bash scripts/setup-vm.sh`. It asks for the admin email and password, writes `.env` with a random secret, then builds and starts everything. The manual steps are:

```bash
cp .env.example .env        # set AUTH_SECRET, and ADMIN_EMAIL + ADMIN_PASSWORD (or DEMO_USERS=1)
docker compose up -d --build
docker compose logs -f api  # wait for "api: listening on 4000"
```

Open `http://localhost:3000`. From a laptop, reach a remote machine without opening any port: `ssh -L 3000:localhost:3000 <user>@<machine>`, then open `http://localhost:3000`. Data lives in the `dbdata` volume. Update with `git pull && docker compose up -d --build`. On a VM, put it behind HTTPS (a reverse proxy such as Caddy) before sharing the address; over plain http the session cookie is not marked secure.

## Real pipeline

Add the `PIPELINE=real`, `STORAGE_*`, `VISION_*` and `EMBED_*` values from [PIPELINE.md](PIPELINE.md) to the same environment. The image already includes ffmpeg.

## Checked and not checked

Docker Compose was built and run end to end on an 8-vCPU VM (migrations, demo users and data, worker, sign-in through the web service, every page and view). The Render Blueprint has not been run.
