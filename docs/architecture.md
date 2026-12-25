# Architecture

Match Feed reads public Telegram channels and groups with one reader account, matches
new messages against each user's keywords, and delivers the hits to a web feed, a
Telegram bot and an HTTP API for other services. That export API and the history
backfill that feeds it are experimental: they run only with `EXPORT_API=true`.

The design is shaped by one constraint: **Telegram limits the reader account, and that
account is the only thing that cannot be scaled or replaced easily.** The app is built
for a small group of people who know each other, not as a public service.

## Processes and modules

Everything runs in **one Node.js process** with **one SQLite file** (WAL mode). A small
installation needs no queue broker or cache, and a single process makes "one Telegram
request at a time" easy to guarantee.

```mermaid
flowchart LR
  subgraph server[Node.js process]
    api[HTTP API and static web app]
    poller[Scheduler and backfill]
    queue[Telegram request queue]
    notify[Delivery and bot]
    jobs[Digest and retention loops]
    db[(SQLite)]
  end
  web[Browser] <-->|REST and SSE| api
  consumer[Consumer service] <-->|Export API| api
  poller --> queue
  api --> queue
  queue <-->|MTProto, reader account| tg[Telegram]
  notify <-->|Bot API| tg
  api --- db
  poller --- db
  notify --- db
  jobs --- db
```

The repository is a pnpm monorepo: [`apps/server`](../apps/server/src) (Fastify,
better-sqlite3, the `telegram` MTProto client, grammY for the bot) and
[`apps/web`](../apps/web/src) (React, Vite, TanStack Query).
The shapes of the web API are declared once in [`shared/api.ts`](../shared/api.ts) and
used by both, so the two cannot drift apart unnoticed.

| Server module | What it does |
|---|---|
| [`index.ts`](../apps/server/src/index.ts), [`app.ts`](../apps/server/src/app.ts) | Start-up, shutdown order, HTTP setup, error handling |
| [`routes/`](../apps/server/src/routes) | The web API, the event stream and the export API |
| [`auth/`](../apps/server/src/auth) | Sessions, login codes, invites, access checks |
| [`db/`](../apps/server/src/db) | Migrations and queries |
| [`telegram/`](../apps/server/src/telegram) | Reader client, request queue, pacing, link parsing |
| [`poller/`](../apps/server/src/poller) | Scheduler, processing of new messages, history backfill |
| [`matching/`](../apps/server/src/matching) | Text normalisation, keyword rules, duplicate fingerprint |
| [`notify/`](../apps/server/src/notify) | In-process events, delivery rules, digests, the bot |
| [`subscriptions/`](../apps/server/src/subscriptions) | On/off logic shared by the web app and the bot |
| [`maintenance/`](../apps/server/src/maintenance) | Cleanup of old posts |
| [`i18n/`](../apps/server/src/i18n) | English and Russian texts |

The two Telegram connections do different jobs. The **reader** is a user account over
MTProto, because a bot cannot read channels it was not added to. The **bot** confirms
sign-ins and sends notifications, so the reader account never writes to anyone.

Without `TG_SESSION` the process serves the API and the web app only: no polling, bot,
digests or cleanup. Since sign-in goes through the bot, a real installation needs both
the session and a bot token. `pnpm demo` runs on made-up data without either.

## Data model

The schema is built by sequential [migrations](../apps/server/src/db/migrations.ts),
tracked in SQLite's `user_version`. The main tables, with selected columns:

```mermaid
erDiagram
  users ||--o{ subscriptions : owns
  users ||--o{ sessions : has
  users ||--o{ subscription_members : joins
  users ||--o{ source_sets : creates
  subscriptions ||--o{ subscription_members : "shared with"
  subscriptions ||--o{ subscription_sources : reads
  sources ||--o{ subscription_sources : "used by"
  subscriptions ||--o{ keywords : filters
  subscriptions ||--o{ matches : collects
  sources ||--o{ matches : produces
  matches o|--o{ matches : "duplicate of"
  subscription_members ||--o{ member_matches : "own state"
  matches ||--o{ member_matches : "read state"
  source_sets ||--o{ source_set_items : lists
  sources ||--o{ source_set_items : "listed in"
  source_sets ||--o{ subscription_source_sets : "attached by"
  subscriptions ||--o{ subscription_source_sets : attaches
  subscriptions ||--o{ consumers : "exported to"

  users {
    int id PK
    text telegram_user_id
    int is_admin
    text locale
  }
  subscriptions {
    int id PK
    int user_id FK
    int poll_interval_sec
    text delivery_mode
    int retention_days
    int purged_through_id
  }
  sources {
    int id PK
    text username
    text tg_peer_id
    text access_hash
    int last_seen_msg_id
    int next_check_at
  }
  subscription_sources {
    int subscription_id FK
    int source_id FK
    text backfill_state
    int backfill_min_id
  }
  keywords {
    int subscription_id FK
    int source_id FK
    text term
    text kind
  }
  matches {
    int id PK
    int subscription_id FK
    int source_id FK
    int tg_message_id
    text text_hash
    int dup_of_match_id FK
    int is_read
    text origin
  }
  consumers {
    int subscription_id FK
    text token_hash
    int cursor
  }
```

Also: `invites`, `login_codes`, `app_state` (pause timers, digest times) and
`matches_fts`, an FTS5 index for searching the collected posts.

Decisions behind it:

- **A source is global, the link to it is personal.** A channel followed by five people
  is one `sources` row, resolved once and polled once. Each subscription's settings
  (on/off, own keywords, backfill progress) live in `subscription_sources`.
- **A match belongs to a subscription**, unique by `(subscription, source, message)`.
  Re-reading the same messages is therefore harmless.
- **Members share matches but not their state.** The owner's read flag is on the match;
  each member's is in `member_matches`. A missing row means "read", so joining copies
  nothing and old posts do not show up as new.
- **Source sets are live.** Adding a channel to a set adds it to every subscription that
  uses the set ([`sourceSets.ts`](../apps/server/src/db/sourceSets.ts)).
- **Errors are stored as codes**, not sentences, so each reader sees their own language.

## The path of a post

```mermaid
sequenceDiagram
  participant S as Scheduler
  participant Q as Request queue
  participant T as Telegram
  participant D as SQLite
  participant N as Delivery
  participant W as Web app
  participant B as Bot
  participant C as Consumer

  S->>D: sources due now
  S->>Q: messages after last_seen_msg_id
  Q->>T: one request, after a pause
  T-->>S: up to 200 messages, oldest first
  loop each subscription using the source
    S->>S: merge albums, apply keywords, look for a duplicate
    S->>D: insert into matches (the journal)
    S->>N: new original match
    N->>W: SSE event
    W->>D: reload the feed over REST
    N->>B: send, if the recipient wants it now
  end
  S->>D: advance the source cursor
  C->>D: GET /posts after its cursor
  C->>D: POST /ack
```

- The [scheduler](../apps/server/src/poller/scheduler.ts) wakes every 30 seconds. A
  source shared by several subscriptions uses the shortest of their intervals (60
  seconds at least), with some jitter so that sources do not come due together.
- Messages are read **oldest first**, so a backlog is worked through in chunks instead
  of losing everything but the newest.
- [Matching](../apps/server/src/matching/matcher.ts) has no stemming on purpose: for
  Russian it produces too many false hits, and another word form is just another
  keyword. Text is normalised (case, punctuation, "ё") and compared on word boundaries.
- A **duplicate** (same hash of the first 400 normalised characters, within the
  subscription's window) is stored but not shown as a card, notified or exported.
- [Delivery](../apps/server/src/notify/dispatch.ts) is decided per recipient: instant,
  digest or silent, with quiet hours in the **server's** time zone. A subscription with
  more than 50 matches an hour is switched from instant to digest.
- SSE events carry ids, not data. The web app treats them as "reload", so the database
  stays the only source of truth and a missed event costs nothing.
- The two outputs have different guarantees. The export journal is **at least once**:
  the consumer's cursor moves only when it says so
  ([contract](consumer-contract.md)). Bot notifications are **best effort**: the send
  queue is in memory and a match is marked notified before it is sent, so a restart or
  a repeated failure can drop a message. The post itself is still in the feed.

## Living within Telegram's limits

All MTProto calls go through [one queue](../apps/server/src/telegram/queue.ts):

- One request at a time, with a random pause of 1.5 to 3 seconds.
- A `FLOOD_WAIT` pauses the **whole queue**, because the limit is on the account, not on
  the request. The pause lasts as long as Telegram asked. It is stored in the database,
  so a restart does not forget it, and the web app shows it. Waits of up to a minute are
  absorbed by the Telegram library itself.
- A username is resolved **once**, when the source is added; that call is limited much
  more strictly than reading. Polling uses the stored id and access hash.
- Actions in the web app that need Telegram (adding a source, testing keywords) use the
  same queue. During a pause they are refused at once with a message saying how long to
  wait, rather than left hanging.

The [history backfill](../apps/server/src/poller/backfill.ts) reads hundreds of pages,
so it is [paced separately](../apps/server/src/telegram/backfillPace.ts) on top of the
queue:

- It runs after live polling in each tick, within about 20 seconds.
- 10 to 14 seconds between steps and at most 300 requests an hour.
- After a `FLOOD_WAIT` it sits out the full term plus 15 minutes, doubling the extra for
  repeats within a day, up to 4 hours.
- It saves its position after every page and resumes after a restart.

It loads old to new, so journal ids grow with the date within the loaded history, and it
stays quiet: history is marked read and never notified.

## Retention, and how consumers hold it back

[Cleanup](../apps/server/src/maintenance/retention.ts) runs daily and deletes posts
older than the subscription's `retention_days` that are no longer needed:

| Subscription | A post may be deleted when |
|---|---|
| no active consumer | the owner has read it |
| has active consumers | the slowest of them has acknowledged it |

In both cases every member must have read it too, so a member who never opens the feed
keeps posts indefinitely.

A consumer is **active** if it is not revoked and was seen in the last 30 days: one
forgotten token must not stop cleanup for ever. The highest deleted id is kept in
`purged_through_id`, so a consumer that returns late is told about the gap instead of
silently missing posts. Removing a source from a subscription is different: its posts
are deleted at once, whether or not anyone has read them.

## Access control and isolation

- The auth hook ([`plugin.ts`](../apps/server/src/auth/plugin.ts)) requires a session
  for every `/api/*` route except an explicit list, so a new route is closed by default.
  The export prefix is the one exception and checks its own bearer token.
- Data belongs to a user through the subscription. Routes go through
  [`access.ts`](../apps/server/src/auth/access.ts): the owner may change, a member may
  read and gets `403` on changes, anyone else gets `404`, so other people's
  subscriptions look like they do not exist.
- Sources are shared rows, but the source list shows only those in your own
  subscriptions, and a source can be attached by id only if you already use it.
- A source set is private until its author publishes it. A published one can be read and
  attached by everyone, changed only by the author.
- An export token is bound to one subscription and can only read and acknowledge.
- [`isolation.test.ts`](../apps/server/src/auth/isolation.test.ts) checks these rules
  between users.

[SECURITY.md](../SECURITY.md) describes the trust model and its limits.

## Sign-in

There are no passwords. Every user already has Telegram, and signing in through the bot
also gives the app the chat for notifications.

1. The browser gets a six-digit code and a secret. The code lives 5 minutes.
2. The user sends `/login <code>` to the bot.
3. The bot asks to **confirm with a button**, warning against codes received from
   others.
4. The browser, polling with the secret, receives a session cookie.

The confirm step stops a code someone else sent you from being enough on its own. The
secret means that guessing or seeing the six digits does not let another browser collect
the session. Sessions last 90 days, and only a hash of the token is stored
([`session.ts`](../apps/server/src/auth/session.ts)).

Registration is closed: the first account claims the installation (restrict it with
`OWNER_TELEGRAM_ID`), and everyone else needs a single-use invite from that
administrator, because all users share the reader account's limits.

## Internationalisation

The interface and the bot speak English and Russian, without an i18n library.

- Dictionaries are plain objects next to the code that uses them, with the Russian one
  typed as `typeof en`. A missing key is a compile error.
- Word forms use two small [helpers](../apps/web/src/i18n/plural.ts); Russian needs
  three forms.
- The server picks the [language of a request](../apps/server/src/i18n/request.ts) from
  the web app's `X-Locale` header, then the account, then `Accept-Language`, and renders
  stored error codes into it.
- The web app and the bot share one account setting. The export API always answers in
  English, because programs read it.

See also: [installation](installation.md), [usage](usage.md),
[deployment](deployment.md).
