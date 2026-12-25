/**
 * Plain sequential migrations: each runs once, and the version number is kept in
 * `user_version`.
 */
export interface Migration {
  sql: string;
  /**
   * The old behaviour of ALTER TABLE ... RENAME: do not rewrite references held by
   * other tables. Needed where a table is rebuilt by “create new → copy → rename”:
   * during the rename, child tables refer to a name that is already dropped, and
   * the modern mode fails on that.
   *
   * A real rename needs the modern mode: otherwise the foreign keys of child
   * tables keep pointing at a name that is gone.
   */
  legacyRename: boolean;
}

export const migrations: Migration[] = [
  // 001: base tables
  {
    legacyRename: true,
    sql: `
  CREATE TABLE search_groups (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    name                TEXT    NOT NULL,
    enabled             INTEGER NOT NULL DEFAULT 1,
    poll_interval_sec   INTEGER NOT NULL DEFAULT 120,
    delivery_mode       TEXT    NOT NULL DEFAULT 'instant',
    digest_interval_min INTEGER NOT NULL DEFAULT 60,
    quiet_hours         TEXT,
    dedup_window_hours  INTEGER NOT NULL DEFAULT 24,
    retention_days      INTEGER NOT NULL DEFAULT 90,
    created_at          INTEGER NOT NULL
  );

  CREATE TABLE sources (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    search_group_id       INTEGER NOT NULL REFERENCES search_groups(id) ON DELETE CASCADE,
    input                 TEXT    NOT NULL,
    username              TEXT,
    tg_peer_id            TEXT,
    access_hash           TEXT,
    title                 TEXT,
    kind                  TEXT,
    enabled               INTEGER NOT NULL DEFAULT 1,
    status                TEXT    NOT NULL DEFAULT 'pending',
    last_error            TEXT,
    last_seen_msg_id      INTEGER NOT NULL DEFAULT 0,
    last_checked_at       INTEGER,
    next_check_at         INTEGER NOT NULL DEFAULT 0,
    use_own_keywords_only INTEGER NOT NULL DEFAULT 0,
    created_at            INTEGER NOT NULL
  );
  CREATE INDEX idx_sources_due ON sources(enabled, next_check_at);
  CREATE INDEX idx_sources_group ON sources(search_group_id);

  CREATE TABLE keywords (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    search_group_id INTEGER NOT NULL REFERENCES search_groups(id) ON DELETE CASCADE,
    source_id       INTEGER REFERENCES sources(id) ON DELETE CASCADE,
    term            TEXT    NOT NULL,
    kind            TEXT    NOT NULL,
    created_at      INTEGER NOT NULL
  );
  CREATE INDEX idx_keywords_scope ON keywords(search_group_id, source_id);

  CREATE TABLE matches (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    search_group_id INTEGER NOT NULL REFERENCES search_groups(id) ON DELETE CASCADE,
    source_id       INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
    tg_message_id   INTEGER NOT NULL,
    text            TEXT    NOT NULL,
    text_hash       TEXT    NOT NULL,
    message_date    INTEGER NOT NULL,
    link            TEXT    NOT NULL,
    matched_terms   TEXT    NOT NULL DEFAULT '[]',
    sender_title    TEXT,
    has_media       INTEGER NOT NULL DEFAULT 0,
    is_read         INTEGER NOT NULL DEFAULT 0,
    notified_at     INTEGER,
    dup_of_match_id INTEGER REFERENCES matches(id) ON DELETE CASCADE,
    created_at      INTEGER NOT NULL,
    UNIQUE (source_id, tg_message_id)
  );
  CREATE INDEX idx_matches_feed ON matches(search_group_id, is_read, created_at);
  CREATE INDEX idx_matches_dedup ON matches(search_group_id, text_hash, created_at);
  CREATE INDEX idx_matches_pending ON matches(search_group_id, notified_at);
  CREATE INDEX idx_matches_dup_of ON matches(dup_of_match_id);

  CREATE TABLE app_state (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  },

  // 002: full-text search over the collected archive
  {
    legacyRename: true,
    sql: `
  CREATE VIRTUAL TABLE matches_fts USING fts5(
    text,
    content = 'matches',
    content_rowid = 'id',
    tokenize = 'unicode61 remove_diacritics 2'
  );

  INSERT INTO matches_fts(rowid, text) SELECT id, text FROM matches;

  CREATE TRIGGER matches_fts_insert AFTER INSERT ON matches BEGIN
    INSERT INTO matches_fts(rowid, text) VALUES (new.id, new.text);
  END;

  CREATE TRIGGER matches_fts_delete AFTER DELETE ON matches BEGIN
    INSERT INTO matches_fts(matches_fts, rowid, text) VALUES ('delete', old.id, old.text);
  END;

  CREATE TRIGGER matches_fts_update AFTER UPDATE OF text ON matches BEGIN
    INSERT INTO matches_fts(matches_fts, rowid, text) VALUES ('delete', old.id, old.text);
    INSERT INTO matches_fts(rowid, text) VALUES (new.id, new.text);
  END;
  `,
  },
  // 003: a source becomes shared by all search groups (later called subscriptions)
  //
  // A source used to belong to one group, so the same channel in three groups would
  // mean three records and three polls of Telegram. Now there is one record and
  // the link to groups is a separate table: a channel is read once per tick, and
  // what it yields is run through the rules of each group separately.
  //
  // References to `sources` and `matches` in the new tables name the final tables,
  // which appear after the rename: SQLite resolves foreign keys lazily.
  {
    legacyRename: true,
    sql: `
  CREATE TABLE sources_v2 (
    id               INTEGER PRIMARY KEY,
    input            TEXT    NOT NULL,
    username         TEXT,
    tg_peer_id       TEXT,
    access_hash      TEXT,
    title            TEXT,
    kind             TEXT,
    status           TEXT    NOT NULL DEFAULT 'pending',
    last_error       TEXT,
    last_seen_msg_id INTEGER NOT NULL DEFAULT 0,
    last_checked_at  INTEGER,
    next_check_at    INTEGER NOT NULL DEFAULT 0,
    created_at       INTEGER NOT NULL
  );

  INSERT INTO sources_v2
    (id, input, username, tg_peer_id, access_hash, title, kind, status, last_error,
     last_seen_msg_id, last_checked_at, next_check_at, created_at)
  SELECT id, input, username, tg_peer_id, access_hash, title, kind, status, last_error,
         last_seen_msg_id, last_checked_at, next_check_at, created_at
    FROM sources;

  CREATE TABLE group_sources (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    search_group_id       INTEGER NOT NULL REFERENCES search_groups(id) ON DELETE CASCADE,
    source_id             INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
    enabled               INTEGER NOT NULL DEFAULT 1,
    use_own_keywords_only INTEGER NOT NULL DEFAULT 0,
    backfill_pending      INTEGER NOT NULL DEFAULT 0,
    created_at            INTEGER NOT NULL,
    UNIQUE (search_group_id, source_id)
  );

  INSERT INTO group_sources
    (search_group_id, source_id, enabled, use_own_keywords_only, backfill_pending, created_at)
  SELECT search_group_id, id, enabled, use_own_keywords_only, 0, created_at FROM sources;

  DROP TABLE sources;
  ALTER TABLE sources_v2 RENAME TO sources;

  CREATE INDEX idx_sources_due ON sources(next_check_at);
  CREATE INDEX idx_group_sources_group ON group_sources(search_group_id);
  CREATE INDEX idx_group_sources_source ON group_sources(source_id);

  -- One message can now match in several search groups, and each of them gets
  -- its own card, so the unique key is widened.
  DROP TRIGGER matches_fts_insert;
  DROP TRIGGER matches_fts_delete;
  DROP TRIGGER matches_fts_update;

  CREATE TABLE matches_v2 (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    search_group_id INTEGER NOT NULL REFERENCES search_groups(id) ON DELETE CASCADE,
    source_id       INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
    tg_message_id   INTEGER NOT NULL,
    text            TEXT    NOT NULL,
    text_hash       TEXT    NOT NULL,
    message_date    INTEGER NOT NULL,
    link            TEXT    NOT NULL,
    matched_terms   TEXT    NOT NULL DEFAULT '[]',
    sender_title    TEXT,
    has_media       INTEGER NOT NULL DEFAULT 0,
    is_read         INTEGER NOT NULL DEFAULT 0,
    notified_at     INTEGER,
    dup_of_match_id INTEGER REFERENCES matches(id) ON DELETE CASCADE,
    created_at      INTEGER NOT NULL,
    UNIQUE (search_group_id, source_id, tg_message_id)
  );

  INSERT INTO matches_v2
    (id, search_group_id, source_id, tg_message_id, text, text_hash, message_date, link,
     matched_terms, sender_title, has_media, is_read, notified_at, dup_of_match_id, created_at)
  SELECT id, search_group_id, source_id, tg_message_id, text, text_hash, message_date, link,
         matched_terms, sender_title, has_media, is_read, notified_at, dup_of_match_id, created_at
    FROM matches;

  DROP TABLE matches;
  ALTER TABLE matches_v2 RENAME TO matches;

  CREATE INDEX idx_matches_feed ON matches(search_group_id, is_read, created_at);
  CREATE INDEX idx_matches_dedup ON matches(search_group_id, text_hash, created_at);
  CREATE INDEX idx_matches_pending ON matches(search_group_id, notified_at);
  CREATE INDEX idx_matches_dup_of ON matches(dup_of_match_id);

  CREATE TRIGGER matches_fts_insert AFTER INSERT ON matches BEGIN
    INSERT INTO matches_fts(rowid, text) VALUES (new.id, new.text);
  END;

  CREATE TRIGGER matches_fts_delete AFTER DELETE ON matches BEGIN
    INSERT INTO matches_fts(matches_fts, rowid, text) VALUES ('delete', old.id, old.text);
  END;

  CREATE TRIGGER matches_fts_update AFTER UPDATE OF text ON matches BEGIN
    INSERT INTO matches_fts(matches_fts, rowid, text) VALUES ('delete', old.id, old.text);
    INSERT INTO matches_fts(rowid, text) VALUES (new.id, new.text);
  END;

  INSERT INTO matches_fts(matches_fts) VALUES ('rebuild');
  `,
  },

  // 004: multiple users
  //
  // Data belongs to a user through the search group: the group is owned by a user,
  // and everything else (its sources, keywords, matches) follows from it. The
  // source record stays shared: one Telegram account reads it, so a channel that
  // five people care about is polled once.
  //
  // Existing groups go to a placeholder user with no Telegram account. The first
  // person to sign in through the bot claims that record and becomes
  // administrator, so what is already set up is not lost.
  {
    legacyRename: true,
    sql: `
  CREATE TABLE users (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_user_id TEXT UNIQUE,
    telegram_chat_id TEXT,
    display_name     TEXT,
    is_admin         INTEGER NOT NULL DEFAULT 0,
    created_at       INTEGER NOT NULL,
    last_seen_at     INTEGER
  );

  INSERT INTO users (id, telegram_user_id, telegram_chat_id, display_name, is_admin, created_at)
  SELECT 1, NULL,
         (SELECT NULLIF(value, '') FROM app_state WHERE key = 'bot_chat_id'),
         'Владелец', 1, CAST(strftime('%s', 'now') AS INTEGER);

  DELETE FROM app_state WHERE key = 'bot_chat_id';

  -- An invite is single-use: the code is exchanged for an account on the first /start.
  CREATE TABLE invites (
    code       TEXT PRIMARY KEY,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    used_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    used_at    INTEGER,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );

  -- Only the hash of a token is stored: a leaked table does not let anyone sign in.
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX idx_sessions_user ON sessions(user_id);

  -- A one-time code that the browser shows and the bot confirms.
  CREATE TABLE login_codes (
    code       TEXT PRIMARY KEY,
    user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE search_groups_v2 (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id             INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name                TEXT    NOT NULL,
    enabled             INTEGER NOT NULL DEFAULT 1,
    poll_interval_sec   INTEGER NOT NULL DEFAULT 120,
    delivery_mode       TEXT    NOT NULL DEFAULT 'instant',
    digest_interval_min INTEGER NOT NULL DEFAULT 60,
    quiet_hours         TEXT,
    dedup_window_hours  INTEGER NOT NULL DEFAULT 24,
    retention_days      INTEGER NOT NULL DEFAULT 90,
    created_at          INTEGER NOT NULL
  );

  INSERT INTO search_groups_v2
    (id, user_id, name, enabled, poll_interval_sec, delivery_mode, digest_interval_min,
     quiet_hours, dedup_window_hours, retention_days, created_at)
  SELECT id, 1, name, enabled, poll_interval_sec, delivery_mode, digest_interval_min,
         quiet_hours, dedup_window_hours, retention_days, created_at
    FROM search_groups;

  DROP TABLE search_groups;
  ALTER TABLE search_groups_v2 RENAME TO search_groups;

  CREATE INDEX idx_search_groups_user ON search_groups(user_id);
  `,
  },

  // 005: subscriptions and source sets
  //
  // A “search group” is renamed to a subscription: source sets arrive alongside,
  // and two different things both called a group would be confused.
  //
  // A set is a named list of channels attached to a subscription by a live link:
  // a source added to the set later appears by itself in every subscription that
  // uses the set. That is the point of sets.
  {
    legacyRename: false,
    sql: `
  ALTER TABLE search_groups RENAME TO subscriptions;
  ALTER TABLE group_sources RENAME COLUMN search_group_id TO subscription_id;
  ALTER TABLE keywords      RENAME COLUMN search_group_id TO subscription_id;
  ALTER TABLE matches       RENAME COLUMN search_group_id TO subscription_id;

  CREATE TABLE source_sets (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name       TEXT    NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_source_sets_user ON source_sets(user_id);

  CREATE TABLE source_set_items (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    source_set_id INTEGER NOT NULL REFERENCES source_sets(id) ON DELETE CASCADE,
    source_id     INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
    created_at    INTEGER NOT NULL,
    UNIQUE (source_set_id, source_id)
  );
  CREATE INDEX idx_source_set_items_set ON source_set_items(source_set_id);

  CREATE TABLE subscription_source_sets (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    subscription_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
    source_set_id   INTEGER NOT NULL REFERENCES source_sets(id) ON DELETE CASCADE,
    created_at      INTEGER NOT NULL,
    UNIQUE (subscription_id, source_set_id)
  );
  CREATE INDEX idx_subscription_sets_sub ON subscription_source_sets(subscription_id);

  -- Marks a link between a source and a subscription as coming from a set rather
  -- than added by hand: such links are rebuilt when the set changes.
  ALTER TABLE group_sources ADD COLUMN from_source_set_id INTEGER
    REFERENCES source_sets(id) ON DELETE SET NULL;
  `,
  },

  // 006. Pausing a subscription without losing its settings.
  //
  // While a subscription is off its sources are not polled, and the shared cursor
  // `last_seen_msg_id` stays put. Without a cutoff, turning it on would dump the
  // whole backlog, and unevenly at that: a source shared with another active
  // subscription keeps being read and has nothing piled up, while an exclusive one
  // pours out months at once. `resumed_at` evens this out: only what was
  // published after resuming counts.
  {
    legacyRename: false,
    sql: `
  ALTER TABLE subscriptions ADD COLUMN resumed_at INTEGER;
  `,
  },

  // 007. Publishing a source set.
  //
  // Sources are shared already: there is one sources table for the app, and a
  // group is read from Telegram once however many people follow it. Only the
  // visibility is private, so a flag is enough for sharing: everyone sees a
  // published set and may attach it, and only its author changes what is in it.
  {
    legacyRename: false,
    sql: `
  ALTER TABLE source_sets ADD COLUMN is_shared INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX idx_source_sets_shared ON source_sets(is_shared);
  `,
  },

  // 008. Subscription members.
  //
  // The owner runs a subscription and a member gets it as theirs but read-only:
  // they see the feed, sources and keywords and cannot change them. A match stays
  // one shared record, with no copy per member, so everything personal (read,
  // sent to Telegram) lives in `member_matches`.
  //
  // A missing row there means “read, no notification needed”: what piled up
  // before joining is therefore not new to the member, and nothing has to be
  // copied when they join.
  //
  // Delivery settings (mode, quiet hours, digest, pause) are per member: they
  // have another chat and perhaps another time zone.
  {
    legacyRename: false,
    sql: `
  CREATE TABLE subscription_members (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    subscription_id     INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
    user_id             INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    enabled             INTEGER NOT NULL DEFAULT 1,
    delivery_mode       TEXT    NOT NULL DEFAULT 'instant',
    digest_interval_min INTEGER NOT NULL DEFAULT 60,
    quiet_hours         TEXT,
    created_at          INTEGER NOT NULL,
    UNIQUE (subscription_id, user_id)
  );
  CREATE INDEX idx_members_user ON subscription_members(user_id);

  CREATE TABLE member_matches (
    member_id   INTEGER NOT NULL REFERENCES subscription_members(id) ON DELETE CASCADE,
    match_id    INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    is_read     INTEGER NOT NULL DEFAULT 0,
    notified_at INTEGER,
    PRIMARY KEY (member_id, match_id)
  ) WITHOUT ROWID;
  CREATE INDEX idx_member_matches_match ON member_matches(match_id);
  CREATE INDEX idx_member_matches_unread ON member_matches(member_id, is_read);
  `,
  },

  // 009. Delivering data to external consumers.
  //
  // A consumer is a separate service that fetches a subscription’s posts over
  // HTTP. The journal already exists: every `matches` record has a growing id, so
  // there is no separate queue. match-feed keeps the consumer’s cursor, the id of
  // the last acknowledged post, and retention depends on it. A token is stored
  // only as SHA-256 and is bound to one subscription.
  //
  // `origin` tells the history backfill from live polling: old posts get new ids,
  // and a consumer benefits from knowing that they are not fresh news.
  //
  // The depth of the backfill (`backfill_days`) belongs to the subscription, its
  // progress to the link with a source: the backfill goes page by page and must
  // continue where it stopped after a restart. `backfill_upper_id` is the source’s
  // cursor at the start: the backfill reads up to it, regular polling beyond.
  //
  // `purged_through_id` is the highest id removed by retention. A returning
  // consumer learns from it that some posts are lost.
  {
    legacyRename: false,
    sql: `
  CREATE TABLE consumers (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    subscription_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
    name            TEXT    NOT NULL,
    token_hash      TEXT    NOT NULL UNIQUE,
    cursor          INTEGER NOT NULL DEFAULT 0,
    created_at      INTEGER NOT NULL,
    last_seen_at    INTEGER,
    revoked_at      INTEGER
  );
  CREATE INDEX idx_consumers_subscription ON consumers(subscription_id);

  ALTER TABLE matches ADD COLUMN origin TEXT NOT NULL DEFAULT 'live';
  CREATE INDEX idx_matches_export ON matches(subscription_id, id);

  ALTER TABLE subscriptions ADD COLUMN backfill_days INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE subscriptions ADD COLUMN purged_through_id INTEGER NOT NULL DEFAULT 0;

  ALTER TABLE group_sources ADD COLUMN backfill_state TEXT NOT NULL DEFAULT 'none';
  ALTER TABLE group_sources ADD COLUMN backfill_min_id INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE group_sources ADD COLUMN backfill_upper_id INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE group_sources ADD COLUMN backfill_loaded INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE group_sources ADD COLUMN backfill_reached INTEGER;
  ALTER TABLE group_sources ADD COLUMN backfill_error TEXT;
  `,
  },

  // 010. Two-step login.
  //
  // `requested_by` is the user who sent /login and still has to press the confirm
  // button; `user_id` is set only by that confirmation. `browser_hash` is the
  // SHA-256 of a secret known only to the browser that asked for the code, so
  // guessing the six digits is not enough to collect the session.
  {
    legacyRename: false,
    sql: `
  ALTER TABLE login_codes ADD COLUMN requested_by INTEGER REFERENCES users(id) ON DELETE CASCADE;
  ALTER TABLE login_codes ADD COLUMN browser_hash TEXT;
  `,
  },

  // 011. The table that links sources to subscriptions gets the current name.
  {
    legacyRename: false,
    sql: `
  ALTER TABLE group_sources RENAME TO subscription_sources;
  DROP INDEX IF EXISTS idx_group_sources_group;
  DROP INDEX IF EXISTS idx_group_sources_source;
  CREATE INDEX idx_subscription_sources_subscription ON subscription_sources(subscription_id);
  CREATE INDEX idx_subscription_sources_source ON subscription_sources(source_id);
  `,
  },

  // 012. Interface language of an account. Accounts that already exist have been
  // using the Russian interface and keep it.
  {
    legacyRename: false,
    sql: `
  ALTER TABLE users ADD COLUMN locale TEXT;
  UPDATE users SET locale = 'ru' WHERE telegram_user_id IS NOT NULL;
  `,
  },

  // 013. Source ids are never reused. Consumers of the export API tell posts apart
  // by (source id, message id), so the id of a deleted source must not go to the
  // next one added.
  {
    legacyRename: true,
    sql: `
  CREATE TABLE sources_v3 (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    input            TEXT    NOT NULL,
    username         TEXT,
    tg_peer_id       TEXT,
    access_hash      TEXT,
    title            TEXT,
    kind             TEXT,
    status           TEXT    NOT NULL DEFAULT 'pending',
    last_error       TEXT,
    last_seen_msg_id INTEGER NOT NULL DEFAULT 0,
    last_checked_at  INTEGER,
    next_check_at    INTEGER NOT NULL DEFAULT 0,
    created_at       INTEGER NOT NULL
  );
  INSERT INTO sources_v3
    (id, input, username, tg_peer_id, access_hash, title, kind, status, last_error,
     last_seen_msg_id, last_checked_at, next_check_at, created_at)
  SELECT id, input, username, tg_peer_id, access_hash, title, kind, status, last_error,
         last_seen_msg_id, last_checked_at, next_check_at, created_at
    FROM sources;
  DROP TABLE sources;
  ALTER TABLE sources_v3 RENAME TO sources;
  CREATE INDEX idx_sources_due ON sources(next_check_at);
  `,
  },

  // 014. The feed is ordered by the date of the post.
  {
    legacyRename: false,
    sql: `
  CREATE INDEX idx_matches_date ON matches(message_date, id);
  `,
  },

  // 015. Loaded history used to be left waiting for delivery, so whatever is still
  // waiting (quiet hours, say) must not go out after the upgrade.
  {
    legacyRename: false,
    sql: `
  UPDATE matches SET notified_at = created_at WHERE origin = 'backfill' AND notified_at IS NULL;
  `,
  },

  // 016. “Catch-up” (the one-time read of recent posts) gets a name of its own,
  // apart from the history backfill.
  {
    legacyRename: false,
    sql: `
  ALTER TABLE subscription_sources RENAME COLUMN backfill_pending TO catch_up_pending;
  `,
  },
];
