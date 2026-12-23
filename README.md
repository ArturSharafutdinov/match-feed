# Match Feed

Self-hosted keyword monitoring for public Telegram channels and groups, for several
users. You list the sources and the words you care about; matching posts appear in
a web feed with a link to the original, a Telegram bot notifies you, and other
services can pull them through an export API. A bot can only read chats it has been
added to, so Match Feed reads through a separate Telegram user account over MTProto,
without joining the sources.

![The feed in the dark theme: subscriptions, new matches and the selected post](docs/images/feed-dark.jpg)

| Light theme | Keywords of a subscription |
|---|---|
| ![The feed in the light theme](docs/images/feed-light.jpg) | ![Required words, any-of words and stop words](docs/images/keywords-light.jpg) |

<p align="center">
  <img src="docs/images/phone.jpg" width="260" alt="The feed on a phone">
</p>

## Features

- Three keyword lists: required, any of, stop words. Whole words and phrases; an
  empty "any of" list takes everything.
- A dry run of the rules over the last 50 messages of a source.
- Cross-posts of the same text are merged into one card.
- Notifications per subscription: instant, digest or silent, with quiet hours.
  Above 50 matches an hour, instant switches to digest.
- Source sets reused across subscriptions; read-only sharing with other users.
- A bot to mark matches as read and to pause subscriptions.
- An export API with per-subscription tokens and an optional history backfill of up
  to 90 days.
- English and Russian, light and dark themes.

## Try it without Telegram

```bash
pnpm install
pnpm demo
```

Open http://localhost:3999/demo. The data is made up, and neither the poller nor the
bot is started ([demo script](apps/server/scripts/demo.ts)). Requires Node 22.18 or
newer and pnpm 10.

## Architecture

```mermaid
flowchart LR
  TG[Telegram] <-->|MTProto| Q[Request queue]
  subgraph server[One Node.js process]
    Q <--> P[Poller and backfill]
    P --> M[Keyword matcher]
    M --> DB[(SQLite)]
    DB --> API[Fastify API]
    DB --> BOT[grammY bot]
  end
  API <-->|REST, SSE| WEB[React web app]
  API <-->|export API| EXT[Other services]
  BOT <-->|Bot API| USER[User in Telegram]
```

The server is Fastify, better-sqlite3, grammY and GramJS; the web app is React, Vite
and TanStack Query. More in [docs/architecture.md](docs/architecture.md).

## Engineering decisions

**One queue for all reading.** Every MTProto request goes through
[a single sequential queue](apps/server/src/telegram/queue.ts) with a 1.5–3 s pause
between calls. A `FLOOD_WAIT` stops the whole queue, because the limit belongs to
the account, and the pause is stored in the database so a restart does not forget
it. A source name is [resolved once](apps/server/src/telegram/resolve.ts), since
that call is strictly rate-limited.

**History is read slowly.** The [backfill](apps/server/src/poller/backfill.ts) runs
after live polling, within a time budget. It has
[its own pace](apps/server/src/telegram/backfillPace.ts): at least 10 s between
steps and at most 300 requests an hour. After a `FLOOD_WAIT` it waits the full term
plus a cool-down that grows with repeated failures.

**Export is a journal with a cursor.** Consumers
[pull posts by increasing id](apps/server/src/routes/export.ts) and acknowledge what
they have processed, which gives at-least-once delivery. Cleanup keeps what the
slowest active consumer has not acknowledged; a consumer silent for 30 days stops
holding it back. If posts past a consumer's cursor have been purged, the response
says `gap: true` instead of skipping them silently.

**Users are isolated.** [Access checks](apps/server/src/auth/access.ts) answer 404
for someone else's subscription, so it cannot be told apart from a missing one, and
403 when a read-only member tries to change it. A source followed by several users
is still polled once. [Tests](apps/server/src/auth/isolation.test.ts) cover the
boundaries.

**Sign-in without passwords.** The browser shows a
[one-time code](apps/server/src/auth/session.ts); you send it to the bot and
[confirm with a button](apps/server/src/notify/botLoginHandlers.ts), so sending a
code someone talked you into is not enough on its own. Only the browser that
requested the code can redeem it, and session tokens are stored as hashes.

**Errors are stored as codes.** The database keeps
[a code and its argument](apps/server/src/i18n/errors.ts), not a sentence, so one
record reads in each viewer's language. Dictionaries are plain typed objects: a
missing translation is a type error.

## Running your own instance

> [!WARNING]
> Reading uses a real Telegram user account over MTProto. This is subject to
> [Telegram's API terms](https://core.telegram.org/api/terms), and Telegram can limit
> or ban the account. Use a separate account on a separate number, never your own.

You need `api_id` and `api_hash` from https://my.telegram.org, a bot token from
[@BotFather](https://t.me/BotFather), Node and pnpm as above, and Docker for a
permanent install.

```bash
git clone https://github.com/ArturSharafutdinov/match-feed.git
cd match-feed
cp .env.example .env
pnpm install
```

Fill in `.env`: the API keys, the bot token and name, and your
[numeric Telegram ID](docs/installation.md#your-numeric-telegram-id) in
`OWNER_TELEGRAM_ID`. Without it, whoever writes to the bot first becomes the
administrator. Then sign the reader account in and put the printed `TG_SESSION` into
`.env`:

```bash
pnpm tg:login
```

Start the app. The container runs as user 1000 and has to own `data/`, which matters
on Linux:

```bash
mkdir -p data
```

```bash
sudo chown -R 1000:1000 data
```

```bash
docker compose up -d --build
```

Send `/start` to your bot, then open http://localhost:3001 and sign in. For development, `pnpm dev` serves the app on http://localhost:5173;
`pnpm test`, `pnpm lint` and `pnpm build` do what their names say.

## Documentation

- [Installation](docs/installation.md)
- [Usage](docs/usage.md)
- [Deployment](docs/deployment.md)
- [Architecture](docs/architecture.md)
- [Export API contract](docs/consumer-contract.md)
- [Security](SECURITY.md)

## License

[GPL-3.0-or-later](LICENSE). The `telegram` library (GramJS) depends on GPL-3.0 code.
