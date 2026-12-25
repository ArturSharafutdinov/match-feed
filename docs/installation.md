# Installation

This guide takes you from a fresh clone to a signed-in owner on your own computer. To run Match Feed on a server, see [deployment.md](deployment.md).

## Before you start

- Node.js 22.18 or newer (the repository's `.nvmrc` selects 24).
- pnpm 10.
- A Telegram account for reading channels, preferably a separate one (see below).

```bash
node --version
```

```bash
pnpm --version
```

If `pnpm` is missing, run `corepack enable`. Newer Node.js releases do not include Corepack: there, run `npm install -g pnpm@10`.

```bash
git clone https://github.com/ArturSharafutdinov/match-feed.git match-feed
cd match-feed
pnpm install
```

To look around before setting up Telegram, run the demo. It uses made-up data and never connects to Telegram. Open the address it prints; set `DEMO_PORT` if port 3999 is taken.

```bash
pnpm demo
```

`better-sqlite3` is a native module. If no prebuilt binary fits your system, the install compiles it, which needs Python, `make` and a C++ compiler.

## The two accounts and the bot

- **Reader account**: the Telegram account the server signs in as, to read public
  groups and channels. It only reads: it sends nothing and joins nothing. A
  separate account is recommended, because:
  - the session string the server stores gives full access to that account, so
    with your own account a leaked `.env` exposes your private chats;
  - automated reading can lead Telegram to limit an account, and that is best not
    the account you talk to people from.

  Your own account works if you accept those two risks.
- **Your account**: the one you message the bot from, to sign in and receive notifications.
- **The bot**: confirms sign-ins and sends notifications. It does not read your sources.

### API credentials for the reader

1. Sign in at [my.telegram.org](https://my.telegram.org) with the reader account's phone number.
2. Open **API development tools** and create an application.
3. Copy `api_id` and `api_hash`.

### The bot

1. In Telegram, open [@BotFather](https://t.me/BotFather) and send `/newbot`.
2. Choose a name and a username.
3. Copy the token and note the username.

## Set up

```bash
pnpm setup:telegram
```

The command asks for `api_id`, `api_hash` and the bot token, signs in the reader
account and writes `.env`. It finds the bot's username and your numeric Telegram
ID by itself: with a separate reader account it asks you to send your bot a
message. Run it again to change an answer, with the app stopped. Then go to
[Run](#run).

## Configure by hand

Instead of the setup command, or to change other settings.

### Your numeric Telegram ID

Setting it means that only your account can become the owner. To find it, send any message to your new bot from your own account, then ask the Bot API what the bot received. Do this before you start the app.

Run the first command, paste the token and press Enter, then run the rest:

```bash
read -rs BOT_TOKEN
```

```bash
curl -s "https://api.telegram.org/bot$BOT_TOKEN/getUpdates"
unset BOT_TOKEN
```

Your ID is the number in `"from":{"id":...}`.

### The variables

```bash
cp .env.example .env
chmod 600 .env
```

Edit `.env` in the repository root. Put each value on its own line, without a comment after it. A variable already set in the environment takes priority over the file.

| Variable | Required | Default | What it is |
|---|---|---|---|
| `TG_API_ID` | yes | none | `api_id` from my.telegram.org. |
| `TG_API_HASH` | yes | none | `api_hash` from my.telegram.org. |
| `TG_SESSION` | for polling and the bot | empty | Reader account session, printed by `pnpm tg:login`. Without it the server starts, but reads nothing and does not start the bot, so nobody can sign in. |
| `TG_BOT_TOKEN` | for sign-in | empty | Token from BotFather. |
| `TG_BOT_USERNAME` | recommended | empty | Your bot's username, with or without `@`. Used for the **Open bot** button and invite links. |
| `OWNER_TELEGRAM_ID` | recommended | empty | Digits only. When set, only this account can become the owner. |
| `APP_URL` | on a server | `http://localhost:3001` | The address people open. If it starts with `https://`, the session cookie is `Secure`. |
| `TRUST_PROXY` | no | empty | Which proxies may report the client IP. See [deployment.md](deployment.md). |
| `HOST` | no | `127.0.0.1` | Address the server listens on. The Docker image sets `0.0.0.0`; do not override it there. |
| `PORT` | no | `3001` | Server port. Keep `3001` for `pnpm dev` and Docker Compose, which expect it. |
| `DB_PATH` | no | `./data/app.db` | SQLite database, relative to the repository root. Docker Compose sets `/data/app.db`. |
| `EXPORT_API` | no | empty | `true` turns on the experimental [export API](consumer-contract.md) and history loading. |
| `DOMAIN` | Docker Compose with Caddy | empty | Domain for automatic HTTPS. The app itself does not read it. |

### Sign in the reader account

```bash
pnpm tg:login
```

Enter the **reader** account's phone number, the code Telegram sends to it and, if set, its two-step verification password. The script prints a `TG_SESSION=...` line. Add it to `.env`, replacing the empty one. Treat it like a password.

## Run

For development, with reload on changes:

```bash
pnpm dev
```

Open `http://localhost:5173`. The API runs on port 3001 and the development server forwards `/api` to it.

For normal use, build the web app and start the server, which serves both on one port:

```bash
pnpm build
pnpm --filter server start
```

Open `http://localhost:3001`. Restart the server after changing `.env`.

Run only one instance per bot token and reader session at a time.

## Become the owner

On a new install, the first account to send `/start` or `/login` to the bot becomes the owner and administrator. With `OWNER_TELEGRAM_ID` set, only that account can. Without it, sign in right away: the server logs a warning until someone owns the install.

1. Open the app. The sign-in page shows a six-digit code.
2. From your own account, press **Open bot**, or send `/login 123456` to the bot with your code.
3. Press **✓ Confirm sign-in** under the bot's reply.

The page signs you in by itself. A code lasts 5 minutes and a session 90 days. Confirm only a sign-in that you started.

## Invite others

There is no open registration: everyone shares the one reader account and its Telegram limits.

1. Open **Access** in the sidebar (administrator only).
2. Press **Create invite** and send the link to the person. If `TG_BOT_USERNAME` is empty, you get a `/start` command to send instead.
3. They open the link, and the bot creates their account. Then they sign in with `/login` as above.

An invite works once and lasts a week. There is currently no screen for removing a user, so invite only people you trust.

Next: [usage.md](usage.md).

## Upgrade

Stop the server, then back up the database. With the server stopped, copying the whole `data` folder is safe.

```bash
cp -R data "data-backup-$(date +%F)"
```

```bash
git pull
pnpm install --frozen-lockfile
pnpm build
pnpm --filter server start
```

The database schema is migrated on start. Migrations only go forward: to return to an older version, restore the backup made before the upgrade.

## Troubleshooting

| Symptom | What to do |
|---|---|
| `Invalid configuration (...)` on start | Fix the variables named in the brackets. |
| `[poller] no Telegram session, polling is off` | Run `pnpm tg:login`, add `TG_SESSION` to `.env`, restart. |
| The bot does not answer | The log must show `[bot] started`. It starts only when both `TG_SESSION` and `TG_BOT_TOKEN` are set. |
| `[bot] could not start` | Wrong token, or another process is using the same bot. Fix it and restart. |
| The bot says it is invite-only, or to register first | On a new install, check `OWNER_TELEGRAM_ID`. Otherwise ask the owner for an invite. |
| The page does not stay signed in | `APP_URL` starts with `https://` but you open the app over plain HTTP. Make them match. |
| "The Telegram session is invalid or revoked" | Run `pnpm tg:login` again and update `TG_SESSION`. |
| "Telegram has temporarily limited requests" | Wait. Checking resumes by itself. |
| A source shows **needs joining** | Join it from the reader account, then press **Try again** on the source. |
| `EADDRINUSE` | Something else uses the port, often a second copy of the app. |
| `better-sqlite3` fails to load after changing Node.js version | Run `pnpm rebuild better-sqlite3`. |
