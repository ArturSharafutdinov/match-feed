# Security

## Reporting a vulnerability

Please report it privately: open the **Security** tab of this repository and choose
**Report a vulnerability** (GitHub private vulnerability reporting). Do not open a public
issue for it.

Include what you did, what happened, what you expected and the version or commit. Do not
send real session strings, tokens or databases. This is a personal project: there is no
bounty and no promised response time. Fixes go to the latest version only.

## Trust model

Match Feed is a self-hosted app for its owner and people the owner invites.

| Who | What they can do |
|---|---|
| Whoever runs the server | Everything: read the database and the secrets, use the reader account and the bot. Users have to trust this person. |
| Administrator (the first account) | Create and revoke invites and see the list of users. The web app does not show them other users' private subscriptions. |
| Invited user | Manage their own subscriptions, read those shared with them, and use the shared reader account within its limits. |
| Export consumer (only with `EXPORT_API=true`) | Read and acknowledge the posts of one subscription. |
| Anyone else | Request a sign-in code, and write to the bot, which does not register them without an invite. |

Invite only people you trust. Separation between users is enforced by the app, but they
all share one Telegram account and one server.

## What the app stores

In the SQLite database (`data/app.db`, **not encrypted**):

- users: Telegram user and chat IDs, display name, language;
- subscriptions, sources, keywords, source sets, memberships, read state;
- the text of matched posts, their links, and the author signature or forwarded-from
  name when Telegram provides one. In public groups these are messages written by other
  people;
- SHA-256 hashes of session tokens, export tokens and the browser secret of a sign-in;
- unused and used invite codes and pending sign-in codes, **in plain text**.

In `.env` or the environment, in plain text: `TG_API_HASH`, `TG_SESSION` and
`TG_BOT_TOKEN`. The phone number, login code and two-step password of the reader account
are typed into `pnpm tg:login` and go to Telegram only.

Matches sent as notifications travel through Telegram's bot chat. Server logs can
contain source names and error details.

## Protecting the secrets

- **`TG_SESSION` gives full access to the reader account**, not just reading. Use a
  separate account, not your own. If it may have leaked, end that session in Telegram
  (Settings, Devices) and run `pnpm tg:login` again.
- **`TG_BOT_TOKEN`** lets its holder act as your bot: read what people send it and send
  them messages. If it leaked, revoke it in @BotFather.
- Restrict access to `.env`, the `data` directory and backups.
- Serve the app over HTTPS and set `APP_URL` to the `https://` address. Over plain HTTP
  the session cookie can be intercepted.
- Set `OWNER_TELEGRAM_ID` before the first start, so that nobody else can claim the
  installation.

## What protects the web app

- Sign-in by a one-time code confirmed with a button in the bot, tied to the browser
  that requested the code.
- `HttpOnly`, `SameSite=Lax` session cookies, `Secure` over HTTPS; no CORS.
- A strict Content-Security-Policy and related headers.
- Per-IP rate limits on the sign-in endpoints and a per-token limit on the export API.

## Known limits

- **There is no way to remove a user or end their sessions from the interface.** Sign
  out ends only the current browser's session; other sessions live for up to 90 days.
  To act sooner you have to edit the database. This signs everyone out (Docker Compose
  install):

  ```sh
  docker compose exec match-feed node -e \
    "require('better-sqlite3')('/data/app.db').prepare('DELETE FROM sessions').run()"
  ```

  Deleting a row from `users` removes that person with their subscriptions and sessions.
  Back up the database first.
- **A user who is talked into pressing Confirm on someone else's sign-in code gives that
  person a session**, and see above about ending it.
- Whoever controls a user's Telegram account can sign in as that user.
- Invite links are bearer links: whoever opens one first gets the account. They work
  once and expire after a week.
- Signed-in users see the names of all other users, and can add any of them as a
  read-only member of their own subscription, which starts sending that person its
  notifications without asking. The member can leave or switch them off.
- There are no per-user quotas. One user can add enough sources to slow polling for
  everyone or get the reader account rate-limited by Telegram.
- Sign-in can be blocked for a few minutes by someone who requests many codes from many
  addresses. Rate limits are kept in memory and reset on restart.
- If the app is behind no proxy but has an `https://` `APP_URL`, clients on a private
  network can fake their IP address for rate limits. Set `TRUST_PROXY=off` in that case.
- The database and backups are not encrypted by the app.

Using a user account to read channels is subject to Telegram's terms. The app paces its
requests, but cannot guarantee that Telegram will not limit or ban the reader account.
