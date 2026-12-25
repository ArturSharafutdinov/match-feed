# Deployment

Two ways to run Match Feed on a server: Docker Compose with the bundled Caddy proxy, or [Coolify](https://coolify.io). The examples use `feed.example.com`; replace it with your domain.

Read [installation.md](installation.md) first for the Telegram accounts, the bot and every `.env` variable.

## Before you start

- A server with Docker (the Coolify installer sets it up for you).
- A DNS A record for your domain pointing at the server. If your DNS provider offers a traffic proxy (such as Cloudflare's), turn it off for this record.
- Ports 80 and 443 open, plus your SSH port.
- Only one running instance. Stop any local copy that uses the same bot token or reader session.

## Settings that matter on a server

- **`APP_URL`**: set it to `https://feed.example.com`. An `https://` address makes the session cookie `Secure` and turns on HSTS.
- **`TRUST_PROXY`**: leave it empty. With an `https://` `APP_URL`, the app then accepts the client IP (used for sign-in rate limits) from proxies on loopback and private networks, which covers Caddy and Coolify. `off` trusts nobody; otherwise list IP addresses or CIDR ranges, separated by commas.
- **`OWNER_TELEGRAM_ID`**: set it. A public install with no owner can be claimed by whoever messages the bot first.
- **`HOST`** and **`PORT`**: do not set `HOST` for Docker (the image listens on `0.0.0.0` inside the container), and keep `PORT` at `3001`.
- **Time zone**: quiet hours use the server process's local time, normally UTC in a container. To change it, add for example `TZ=Europe/Berlin`.

## Docker Compose with Caddy

Compose publishes the app on `127.0.0.1:3001` only. The `public` profile adds Caddy on ports 80 and 443, which obtains and renews the TLS certificate.

Get the code and create `.env`:

```bash
git clone https://github.com/ArturSharafutdinov/match-feed.git match-feed
cd match-feed
cp .env.example .env
chmod 600 .env
```

Set at least these in `.env`:

```bash
TG_API_ID=12345
TG_API_HASH=your_api_hash
TG_BOT_TOKEN=your_bot_token
TG_BOT_USERNAME=your_bot_username
OWNER_TELEGRAM_ID=your_numeric_id
APP_URL=https://feed.example.com
DOMAIN=feed.example.com
```

The database lives in `./data`. The container runs as user ID 1000, which must be able to write there:

```bash
mkdir -p data
sudo chown -R 1000:1000 data
```

Build the image and sign in the reader account (no Node.js needed on the server):

```bash
docker compose build
docker compose run --rm match-feed node_modules/.bin/tsx apps/server/scripts/login.ts
```

Add the printed `TG_SESSION=...` line to `.env`, then start:

```bash
docker compose --profile public up -d
```

Check it:

```bash
docker compose ps
docker compose logs --tail 50 match-feed
curl https://feed.example.com/api/health
```

The health check answers `{"ok":true}`, and the log shows `[poller] started` and `[bot] started`. Then [sign in as the owner](installation.md#become-the-owner).

After editing `.env`, run the `up -d` command again. `docker compose restart` does not reread it.

### With your own reverse proxy

Leave out the profile and point your proxy at `http://127.0.0.1:3001`. Live updates arrive over server-sent events: the app asks nginx not to buffer them, while other proxies may need response buffering turned off.

```bash
docker compose up -d --build
```

## Coolify

Install Coolify on the server by following its [installation guide](https://coolify.io/docs/get-started/installation), and create the administrator account immediately. Connect your Git repository under **Sources**.

Create an application from the repository:

| Setting | Value |
|---|---|
| Build pack | **Dockerfile** (not Docker Compose: Coolify has its own proxy, so Caddy is not needed) |
| Dockerfile Location | `/Dockerfile` |
| Ports Exposes | `3001` |
| Domain | `https://feed.example.com` |

Before the first deployment:

1. **Storage**: under **Configuration > Persistent Storage**, choose **Add > Volume Mount**, name it `match-feed-data` and set the destination path to `/data`. Without it the database is lost on the next deployment.
2. **Environment variables**: add `TG_API_ID`, `TG_API_HASH`, `TG_SESSION`, `TG_BOT_TOKEN`, `TG_BOT_USERNAME`, `OWNER_TELEGRAM_ID` and `APP_URL`. None of them is needed at build time. Get `TG_SESSION` by running `pnpm tg:login` on your own computer.
3. **Health check**: leave the dashboard health check off. Its HTTP mode needs `curl` or `wget` inside the image, and this image has neither.

Deploy, check `https://feed.example.com/api/health`, and sign in. With automatic deployment enabled, a push to the branch deploys it.

The repository's GitHub Actions workflow runs tests and a build, but Coolify does not wait for it: a commit with failing tests is still deployed if the image builds.

## Public demo

[`docker-compose.demo.yml`](../docker-compose.demo.yml) runs a read-only demo with made-up data. It needs no Telegram account, no `.env` and no volume: any visitor is signed in, every change is refused, and the data is recreated once a day so that the posts stay recent.

With Coolify, create an application from the repository:

| Setting | Value |
|---|---|
| Build pack | **Docker Compose** |
| Docker Compose Location | `/docker-compose.demo.yml` |
| Domain for `match-feed-demo` | `https://demo.example.com:3001` |
| Environment variable `DEMO_URL` | `https://demo.example.com` |

The `:3001` in the domain tells Coolify which port of the container to forward to; visitors do not type it. Point the domain's A record at the server first.

On a server without Coolify, run it behind your own TLS proxy:

```bash
DEMO_URL=https://demo.example.com docker compose -f docker-compose.demo.yml up -d --build
```

The demo publishes no port to the host, so the proxy has to share a Docker network with it.

## Volumes

| Where | What it holds |
|---|---|
| `./data` (Compose) or the volume at `/data` (Coolify) | The database: accounts, subscriptions, matches. |
| `caddy-data`, `caddy-config` (Compose) | Certificates and Caddy state. |

`.env` is not in any volume. Keep a private copy of it: it holds the bot token and the reader session.

## Backups

The database uses SQLite's WAL mode: recent writes sit in `app.db-wal`, so copying `app.db` alone from a running app can lose data or produce a broken copy. Use SQLite's backup function, which gives a consistent single file while the app runs.

### Docker Compose

```bash
docker compose exec -T match-feed node -e "const D=require('better-sqlite3');const db=new D('/data/app.db');db.backup('/data/backup.db').then(()=>db.close())"
cp data/backup.db "match-feed-$(date +%F).db"
```

Copy the result off the server. To automate it, run the same commands from cron in the project folder.

### Coolify

1. Add a **Scheduled Task** to the application with this command:

```bash
node -e "const D=require('better-sqlite3');const db=new D('/data/app.db');db.backup('/data/backup.db').then(()=>db.close())"
```

2. Under **Backups > Storage backups**, schedule a backup of the `/data` volume to run some time after the task, and copy it to S3-compatible storage or elsewhere off the server.

The archive also contains the live database files, which may be inconsistent. Restore from `backup.db`.

### Restore

With Docker Compose, from the project folder:

```bash
docker compose stop match-feed
sudo rm -f data/app.db-wal data/app.db-shm
sudo cp /path/to/backup.db data/app.db
sudo chown 1000:1000 data/app.db
docker compose start match-feed
```

With Coolify, stop the application in the dashboard, find the volume (Coolify adds a prefix to its name), and copy the file in with a temporary container:

```bash
docker volume ls | grep match-feed-data
docker run --rm -v VOLUME_NAME:/data -v /root/backup.db:/restore.db:ro node:24-slim \
  sh -c 'cp /restore.db /data/app.db && rm -f /data/app.db-wal /data/app.db-shm && chown node:node /data/app.db'
```

Then start the application again.

### Moving a local database to the server

On your computer, stop the app, then make a single-file copy with the `sqlite3` command-line tool and upload it:

```bash
sqlite3 data/app.db ".backup 'match-feed.db'"
scp match-feed.db root@feed.example.com:/root/backup.db
```

Then follow the restore steps above. On a new Compose install, do this after `mkdir -p data` and skip `stop` and `start`. With Coolify, deploy once first so that the volume exists.

## Updating

Back up first. The database is migrated on start and migrations only go forward.

Docker Compose:

```bash
git pull
docker compose --profile public up -d --build
```

Leave out `--profile public` if you use your own proxy.

Coolify: push to the deployed branch, or redeploy from the dashboard. A rollback there restores the previous image, not the previous database: if the newer version migrated the schema, restore the backup as well.

## Troubleshooting

| Symptom | What to do |
|---|---|
| The container keeps restarting with a database error | `./data` is not writable by user ID 1000. Run the `chown` command above. |
| No certificate, or the domain does not open | Check the A record, ports 80 and 443, and `docker compose logs caddy`. |
| Coolify reports the application as unhealthy | Turn the dashboard health check off (see above). |
| `[bot] could not start` | Wrong token, or another instance is using the bot. Stop it and restart. |

See also [installation troubleshooting](installation.md#troubleshooting).
