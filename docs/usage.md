# Usage

Match Feed watches public Telegram groups and channels. When a message matching your keywords appears, it lands in your feed and the bot can notify you. The **How it works** page inside the app covers the same ground.

## Sign in and language

There are no passwords. The sign-in page shows a code: send it to the bot as `/login 123456` (or press **Open bot**), then press **✓ Confirm sign-in**. If someone sent you a code or asked you to send one, press **✕ It’s not me**.

The app and the bot speak English and Russian and share one setting. Switch it at the bottom of the sidebar or on the sign-in page, or send `/language` to the bot.

## Subscriptions

A subscription is one topic, with its own sources, keywords, settings and feed. Create one with **New subscription** in the sidebar. It has the tabs **Matches**, **Sources**, **Keywords** and **Settings**.

Set keywords before adding sources. Without them a subscription takes every post.

## Sources

On the **Sources** tab, paste `https://t.me/name`, `t.me/name`, `@name` or just the name.

- Only public groups and channels work. Private chats and invite links are refused.
- A source with the status **needs joining** has closed history: join it from the reader account, then press **Try again**.
- A newly added source is scanned for its last 50 messages, so matches, and notifications, can appear at once.
- **Test on the last 50** shows what your keywords would match, without saving anything.
- **Check now** asks for a check without waiting for the schedule.
- **Remove from subscription** also deletes this subscription's matches and per-source keywords for that source.

Sources are checked one after another with pauses between requests, so a message can take a few minutes to arrive. Only messages that contain text can match.

## Keywords

| List | Rule |
|---|---|
| **Stop words** | Any hit drops the message. |
| **Required words** | All of them must appear. |
| **Any of these words** | At least one must appear. If the list is empty, everything passes. |

How words are compared:

- Case does not matter, and `ё` equals `е`.
- Punctuation, hyphens and emoji count as spaces: `playstation 5` finds `PlayStation-5`. A `+` or `#` at the end of a name is part of it, so `C++`, `C#` and `C` are three different words.
- Only whole words match: `disc` does not find `discount`.
- Word forms are not guessed: `console` does not find `consoles`. Add each form you need.
- Several words form an exact phrase, in that order.

Ways to add words:

- One at a time on the **Keywords** tab.
- Many at once with **Add a list**: up to 300, separated by new lines, commas or semicolons.
- From the feed: select text in a message and choose **Required**, **Any of** or **Stop word**.

A new word applies to messages that arrive afterwards.

Each source can also have its own words, which are added to the shared ones. With **Own keywords only** checked for a source, the shared "any of" list no longer applies to it. If it has no "any of" words of its own, everything from it passes. Shared required and stop words always apply.

## Feed

The feed shows **New** or **All** matches, can be filtered by dates and searched. The same post from several sources within the duplicate window (24 hours by default) becomes one entry.

Keyboard shortcuts: `j` and `k` move, `e` marks as read, `o` opens the message in Telegram, `/` searches, `?` lists the shortcuts.

## Notifications

Set them on the **Settings** tab.

| Mode | What happens |
|---|---|
| **Instant** (default) | One Telegram message per match. |
| **Digest** | Matches collect for N minutes (60 by default), then arrive together, one message each. |
| **Silent** | Nothing is sent; the feed works as usual. Switching back does not send what piled up. |

- **Quiet hours**: nothing is sent in this window; what piled up arrives after it ends. Hours are in the server's time zone.
- If a subscription gets more than 50 matches in an hour while on **Instant**, it is switched to **Digest** and the app warns you. Narrow the keywords, then switch back.

## Pause

The switch at the top of a subscription pauses it: sources are no longer checked for it, and nothing is deleted. When you turn it on again, it continues from that moment; posts from the pause are not fetched.

**Delete subscription** removes it with its matches and keywords, and cannot be undone.

## Keeping old matches

On the **Settings** tab, **Keep read matches (days)** is 90 by default; 0 keeps everything. Unread matches are not deleted. The exception: when a service is connected to the subscription (see below), cleanup follows what the service has confirmed instead of your read marks.

## Source sets

A source set is a list of channels you attach to subscriptions as a whole.

1. Open **Source sets**, create a set and add sources to it from those already in your subscriptions.
2. On a subscription's **Sources** tab, attach the set.

Changes to the set reach every subscription that uses it. Turn on **shared** to let other users attach your set. Only you can change it, and only the list of channels is shared, not keywords or matches. If you stop sharing it, sources others already have stay with them but no longer follow the set.

## Sharing a subscription

On the **Settings** tab, under **Members**, choose someone who has signed in to the app. The subscription appears in their sidebar under **Shared with me**.

A member:

- sees the feed, sources and keywords, but cannot change them;
- has their own read marks, notification mode, digest interval and quiet hours;
- can mute it for themselves with the switch at the top, or leave it at the bottom of **Settings**.

If the owner pauses or deletes the subscription, or removes the member, it affects the member too.

## The bot

| Command or button | What it does |
|---|---|
| `/start` | Registers you when opened from an invite link; otherwise greets you. |
| `/login 123456` | Starts a sign-in; confirm with **✓ Confirm sign-in** or refuse with **✕ It’s not me**. |
| `/subscriptions` or **📋 Subscriptions** | Lists your subscriptions with **⏸ Turn off**, **▶️ Turn on** and **🔄 Refresh**. |
| `/language` | Chooses English or Russian. |
| `/stop` | Explains how to stop notifications (set subscriptions to silent). |
| **✓ Mark as read** | Under each match; collapses the message. **↩️ Mark as unread** reverts it. |

## Export to another service

A program of your own can read a subscription's posts over HTTP. On the **Settings** tab, under **Other services**, add a service and press **Create token**. The token is shown once. It allows reading and confirming only.

- Set the subscription to **Silent** if you do not want the notifications too.
- **Load history** hands over posts from the last 7 to 90 days. It applies to sources that have not loaded history yet, is read slowly to stay within Telegram's limits, sends no notifications, and arrives in the feed already marked as read.

The API is described in [consumer-contract.md](consumer-contract.md).

## If nothing is found

- The source status should be **working**.
- Run **Test on the last 50** to see whether the words or the source are the problem.
- Add other word forms, and check that no stop word is too general.
- Make sure the subscription and the source are switched on.
