# Export API v1: the consumer contract

Match Feed collects posts from Telegram and stores them. A consumer (for example, a
service that analyses job ads) fetches them over HTTP at its own pace. Match Feed
knows nothing about what the consumer does with the posts, and the consumer knows
nothing about Telegram. This document describes the boundary between the two.

Tokens are issued in the web app: the subscription's **Settings** tab, section
**Other services**. The API answers in English only.

## 1. The idea in one picture

```
Telegram --> Match Feed --> journal of posts (table matches, growing id)
                                ^
                                |  GET  /posts?after=<cursor>   the consumer pulls
                                |  POST /ack                    the consumer confirms
                          consumer service
```

- The base is a **journal with a cursor**, not a queue and not a push. The journal
  already exists: every `matches` record has a growing `id`.
- The consumer fetches pages itself and acknowledges what it has processed. While it
  is down or being deployed, it just resumes from its cursor when it returns (within
  the limits of [retention](#10-retention)).
- There is no "something new arrived" signal in v1 (see section 14).

## 2. Terms

| Term | Meaning |
|---|---|
| **Consumer** | An external service with its own token. One record in the `consumers` table. |
| **Consumer's subscription** | An ordinary Match Feed subscription the token is bound to. It defines the channels and filters, so each consumer has its own data set. |
| **Post** | One Telegram message with non-empty text (an album counts as one). |
| **Cursor** | The `id` of the last acknowledged post. Each consumer has its own. |
| **Journal** | The posts of a subscription in ascending `id` order. |

## 3. Guarantees

What Match Feed promises:

- **At-least-once delivery.** A post may be served again (after a failure before the
  acknowledgement, for example). Retention does not delete what an active consumer
  has not acknowledged. The exceptions are listed below.
- **Order by `id`.** Within a subscription, responses are strictly ascending. Ids are
  not consecutive.
- **A post key:** the pair `(source.id, message_id)`. A consumer must be idempotent
  by this key.
- **No hole between the initial backfill and new posts** (section 8).

What it does not promise:

- Order by publication time. The backfill inserts old posts with new ids, so **the
  cursor is the `id`, not the date**.
- Delay shorter than the polling interval of the source. With the default interval of
  two minutes, a post usually reaches the journal within a few minutes.
- Tracking of edits and deletions in Telegram. A post keeps the text it had when it
  was read.
- That posts survive changes of the subscription. **Removing a source, detaching a
  source set, or removing a source from an attached set deletes that source's posts,
  including unacknowledged ones, and `gap` does not report it.**
- A `source.id` that stays unique for ever. When a source is removed from every
  subscription its record is deleted, and a source added later can get the same id.
  Adding the removed channel again may also give it a different id. If your store
  outlives such changes, compare `source.username` too.

## 4. Access model

- A token is bound to **one subscription**. It allows reading and acknowledging,
  nothing else: a consumer cannot change sources or keywords or manage the
  subscription.
- The consumer's channels and filters are set up in Match Feed. The Telegram account
  stays with Match Feed alone.
- Revoking the token, deleting the consumer or deleting the subscription stops access
  immediately.

## 5. Authorization

```
Authorization: Bearer mf_<43 base64url characters>
```

- A token is 32 random bytes; the `mf_` prefix helps secret scanners find leaks.
- It is shown **once**, when created. The database keeps only its SHA-256.
- It goes in the header, never in the address.
- With the shipped `docker-compose.yml`, a consumer on the same Docker network reaches
  the API at `http://match-feed:3001/api/export/v1`, and should use that address
  instead of going through the public one. A token is required either way.

## 6. Post format

```json
{
  "id": 48213,
  "origin": "live",
  "source": { "id": 7, "username": "remote_jobs", "title": "Remote Jobs", "kind": "channel" },
  "message_id": 5678,
  "published_at": "2026-11-05T09:12:41Z",
  "ingested_at": "2026-11-05T09:14:03Z",
  "text": "Looking for a backend developer ...",
  "link": "https://t.me/remote_jobs/5678",
  "sender_title": null,
  "has_media": false,
  "matched_terms": []
}
```

| Field | Type | Meaning |
|---|---|---|
| `id` | number | Position in the journal, also the cursor. |
| `origin` | `"live"` \| `"backfill"` | `backfill` marks a post from the history load. A consumer may give it another priority, or not notify people about it. |
| `source` | object | The channel or group. `kind` is `channel` or `supergroup`. |
| `message_id` | number | Message number inside the source. For an album, the first message. |
| `published_at` | string | Publication time in Telegram, ISO 8601, UTC, whole seconds. |
| `ingested_at` | string | When the post entered the journal. |
| `text` | string | Message text or media caption, without formatting. Never empty. |
| `link` | string | Link to the message (with the topic number in forum groups). |
| `sender_title` | string \| null | The post author's signature, or the name on a forwarded message whose original account is hidden. Otherwise `null`: ordinary senders in groups are not reported. |
| `has_media` | boolean | The message carries media. Telegram counts a link preview as media. The media itself is not delivered. |
| `matched_terms` | array of strings | The "Required" and "Any of" keywords that matched. Empty when the subscription has neither. |

A consumer must **ignore unknown fields and values** (section 12).

Known limits of v1:

- Addresses hidden behind link text (such as "Apply") are not delivered: `text` holds
  only what is visible. Plain addresses in the text stay.
- Posts without text (a bare picture) never enter the journal.

## 7. Requests

Base path: `/api/export/v1`. Every request needs a token. A consumer may make **300
requests per minute**, counted across all endpoints; beyond that it gets `429` with
`Retry-After` (seconds).

### 7.1 `GET /posts`: fetch a page

| Parameter | Default | Meaning |
|---|---|---|
| `after` | the acknowledged cursor | Return posts with an `id` strictly greater. A whole number, 0 or more; `after=0` reads everything still stored. |
| `limit` | 100 | From 1 to 500. |

Response `200`:

```json
{
  "items": [],
  "next_cursor": 48230,
  "has_more": true,
  "gap": false
}
```

- `items` holds posts (section 6) in ascending `id` order.
- `next_cursor` is the `id` of the last post of the page; for an empty page it equals
  `after`.
- `has_more: true` means there is more, ask for the next page right away.
- `gap: true` means `after` is below the highest post removed by cleanup, so some
  posts after it may be gone (section 10). An active consumer reading from its own
  cursor does not see it. It shows up for one that was away too long, for `after=0`
  and for a new consumer of a subscription that has already been cleaned up.
- The request **does not move** the cursor. Repeat it as often as you like.

### 7.2 `POST /ack`: acknowledge

Send `Content-Type: application/json`:

```json
{ "cursor": 48230 }
```

Response `200`: `{ "cursor": 48230 }`.

- Acknowledge **after** the page is safely stored on your side.
- The cursor only grows. A value below the acknowledged one is not an error: the
  current cursor is returned.
- A value greater than the highest `id` **stored** for the subscription gets
  `400 cursor_ahead`. This can also happen when you repeat an old acknowledgement
  after the newest posts were deleted (by cleanup or by removing a source). Treat it
  as "nothing to do": read `/status` and continue from its `cursor`.

### 7.3 `GET /status`: state

```json
{
  "consumer": { "id": 3, "name": "jobs-parser" },
  "subscription": { "id": 12, "name": "Jobs", "enabled": true },
  "cursor": 48230,
  "latest_id": 48790,
  "lag": 60,
  "purged_through_id": 0,
  "backfill_complete": true,
  "sources": [
    {
      "id": 7, "username": "remote_jobs", "title": "Remote Jobs",
      "status": "ok", "last_checked_at": "2026-11-05T09:14:03Z",
      "backfill": { "state": "done", "days": 30, "loaded": 412, "reached": "2026-11-05T08:55:12Z" }
    }
  ]
}
```

- `latest_id` is the highest stored `id`, or 0 if the subscription has no posts. After
  deletions it can be lower than `cursor`.
- `lag` is the number of posts newer than the cursor (a count, not a difference of
  ids).
- `purged_through_id` is the highest `id` removed by cleanup, 0 if none.
- `sources` lists the sources switched on in the subscription.
- `sources[].status` is `pending`, `ok`, `needs_join` or `error`. A source that is
  `pending`, `needs_join` or `error` yields no posts until it is resolved or fixed in
  Match Feed.
- `sources[].username`, `title` and `last_checked_at` can be `null` before the source
  has been read.
- `backfill.state` is `none` (not requested), `pending`, `running`, `done` or `failed`
  (then `backfill.error` holds a message).
- `backfill.days` is the subscription's current depth setting.
- `backfill.loaded` counts the posts the load added, without duplicates.
- `backfill.reached` is the publication date of the last message loaded, or `null`.
  The load runs forward, so it moves from the start of the window towards today.
- `backfill_complete` is `true` when no source is `pending` or `running`, not counting
  sources with status `needs_join` or `error`. It stays `false` while the subscription
  is paused with a load unfinished.
- `subscription.enabled: false` means the subscription is paused and no new posts will
  appear.

## 8. History backfill

A consumer can start with the history of the last N days and then receive new posts.
The load is configured in Match Feed, not by the consumer.

- The subscription setting **Load history** (`backfill_days`) is **off by default**.
  The web app offers 7, 14, 30, 60 and 90 days; 90 is the maximum. It applies to each
  source of the subscription.
- When it is on, a source added to the subscription is loaded. Creating a consumer, or
  turning the setting on while a consumer exists, queues the sources already there.
- History goes through the same keyword filters as new posts.
- History is read page by page, forward from `now - N days`, through the shared queue
  of Telegram requests, **only after regular polling** in each scheduler tick and
  within a budget of about 20 seconds per tick.
- **The pace is deliberately slow**, to avoid Telegram limits: 10 to 14 seconds
  between steps, about 4 requests a minute, at most 300 an hour. After a `FLOOD_WAIT`
  the load waits out the whole term Telegram named plus 15 minutes; further ones within
  a day double that extra, up to 4 hours. The state survives restarts. A consumer
  notices this only as a load that takes long.
- History posts have `origin: "backfill"`. Within one source their ids grow from older
  to newer posts.
- For a channel that Match Feed has never read before, the first regular poll can run
  first: the latest 50 messages then arrive as `origin: "live"`, with lower ids than
  the older history.
- The load does not notify, neither in Telegram nor in the web app. Its posts count as
  read, and duplicates are detected by publication date.
- Only sources that have not been loaded, or whose load failed, are queued. Raising the
  depth does not extend sources already loaded. A failed load can be restarted with
  **Try again** in **Other services**.
- **No hole.** The load covers history up to the position of regular polling at the
  moment the load starts, and polling covers what comes after. A possible overlap is
  harmless: a post is unique by `(subscription, source, message_id)`.
- Progress is saved page by page and resumes after a restart.
- A consumer need not wait for the load to finish. `backfill_complete` in `/status`
  tells those that want to know.
- Rough load estimate: about 30 channels over a month is some 250 to 300 requests,
  around an hour at this pace, longer for busy channels. An estimate, not a
  measurement.

## 9. Duplicates

Match Feed merges one post from several channels within the subscription's window
(**Merge duplicates**, 24 hours by default, at most 168, 0 turns it off). A consumer
receives **only the originals**.

v1 has no "also seen in N sources" counter, on purpose: the journal only appends, and a
duplicate may show up after the original has been served and acknowledged. What was
served cannot be updated.

For job ads a wider window is worth it (72 hours, say), so that one vacancy posted to
several channels a day apart does not reach your analysis twice.

## 10. Retention

Cleanup runs once a day. `retention_days` (90 by default, 0 keeps everything) is counted
from `ingested_at`. A post is deleted when it is older than that and:

- the subscription has **active consumers**: its `id` is not above the lowest of their
  cursors. Whether the owner has read it in the web app does not matter.
- the subscription has no active consumer: the owner has read it.

In both cases a post also stays while any member of the subscription (another user it is
shared with) has not read it. Duplicates are deleted with their original.

An **active consumer** is one that is not revoked and has made a request in the last 30
days (or was created within them). An abandoned one no longer holds cleanup back,
otherwise one forgotten token would stop it for ever.

`purged_through_id` records the highest `id` removed by cleanup, and `/posts` sets
`gap: true` for a reader below it.

## 11. Errors

Errors of the export API have the format of the rest of the API plus a machine code:

```json
{ "error": "The cursor is past the last id of the subscription", "code": "cursor_ahead" }
```

| HTTP | `code` | When |
|---|---|---|
| 400 | `bad_request` | Invalid `after` or `limit`, or no valid `cursor` in `/ack`. |
| 400 | `cursor_ahead` | Acknowledging more than the highest stored `id`. |
| 401 | `unauthorized` | No token, a wrong one, or the consumer or subscription was deleted. |
| 403 | `revoked` | The token is revoked. |
| 429 | `rate_limited` | Too many requests; see `Retry-After`. |

Responses without a `code`: `500` (`{"error": "Internal server error"}`) and requests
rejected before they reach the API, such as a body that is not valid JSON (`400`), an
unsupported content type (`415`) or an unknown path (`404`). Decide by the HTTP status
when `code` is absent.

On network errors, `429` and `5xx`, retry with exponential backoff and jitter (up to 5
minutes). Retrying `400`, `401` and `403` unchanged is pointless.

## 12. Versions and compatibility

- The version is in the path: `/api/export/v1`.
- **Without a new version**: new response fields, new optional parameters, new
  endpoints, new enum values.
- **Only in a new version** (`v2`): removing or renaming a field, changing its type or
  meaning, changing the rules of the cursor and acknowledgement. `v1` keeps working for
  at least 90 days after `v2` appears.
- So a consumer must ignore unknown fields and tolerate new values of `origin`.

## 13. How to poll

```
cursor = GET /status -> cursor

loop:
  page = GET /posts?after=cursor&limit=100
  for each post in page.items:
      process(post)          # idempotent by (source.id, message_id)
  if page.items is not empty:
      POST /ack { cursor: page.next_cursor }   # after it is safely stored
      cursor = page.next_cursor
  if page.has_more: continue at once
  else: sleep 60 s plus up to 10 s of jitter
```

- There is no need to poll more than once a minute: a source is read at most that
  often.
- If processing is slow, take smaller pages (`limit`). The consumer sets the pace.
- A consumer may keep a copy of the cursor, but the one in Match Feed is authoritative.

## 14. Possible extensions

Not implemented. None of them would break the contract:

- `GET /posts?wait=30`: long polling until new posts appear or a timeout.
- A ping to the consumer's address to make it poll sooner.
- A `urls` field with the addresses hidden behind link text.

A second consumer needs no changes: issue another token.

## 15. Setting up the subscription

Suggested settings for collecting job ads, all changed in Match Feed:

- Notification mode **Silent**. Otherwise every post is sent to the bot (and above 50
  posts an hour the subscription is switched to a digest).
- No **Any of** keywords, so everything from the channels is taken. A few **Stop
  words** ("resume", "looking for a job") cut noise and save processing.
- A duplicate window of 72 hours.
- **Do not pause the subscription.** Posts published during a pause are skipped when it
  is turned on again (the behaviour people want), which for a consumer means lost data.

## 16. Where it lives in the code

- Schema: [`db/migrations.ts`](../apps/server/src/db/migrations.ts). Migration 009 adds
  `consumers`, `matches.origin`, `subscriptions.backfill_days`, `purged_through_id` and
  the load progress columns; migration 011 names the table that holds them
  `subscription_sources`.
- Delivery: [`routes/export.ts`](../apps/server/src/routes/export.ts). The token is
  checked in that plugin; the session check lets through only the `/api/export/v1/`
  prefix.
- Consumers: [`db/consumers.ts`](../apps/server/src/db/consumers.ts) (tokens, cursor)
  and [`routes/consumers.ts`](../apps/server/src/routes/consumers.ts) (management).
- History load: [`poller/backfill.ts`](../apps/server/src/poller/backfill.ts),
  [`db/backfill.ts`](../apps/server/src/db/backfill.ts),
  [`telegram/fetch.ts`](../apps/server/src/telegram/fetch.ts) and
  [`telegram/backfillPace.ts`](../apps/server/src/telegram/backfillPace.ts).
- Cleanup: [`maintenance/retention.ts`](../apps/server/src/maintenance/retention.ts).
- Web app:
  [`ConsumersPanel.tsx`](../apps/web/src/components/consumers/ConsumersPanel.tsx).
- Tests: [`routes/export.test.ts`](../apps/server/src/routes/export.test.ts),
  [`poller/backfill.test.ts`](../apps/server/src/poller/backfill.test.ts),
  [`maintenance/retention.test.ts`](../apps/server/src/maintenance/retention.test.ts).
