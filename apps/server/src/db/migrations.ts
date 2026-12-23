/**
 * Простые последовательные миграции: каждая применяется один раз,
 * номер версии хранится в `user_version`.
 */
export interface Migration {
  sql: string;
  /**
   * Старое поведение ALTER TABLE ... RENAME: не переписывать ссылки в других
   * таблицах. Нужно там, где таблица пересобирается через «создать новую →
   * скопировать → переименовать»: в момент переименования дочерние таблицы
   * ссылаются на уже удалённое имя, и современный режим на этом падает.
   *
   * Для настоящего переименования, наоборот, нужен современный режим — иначе
   * внешние ключи детей останутся висеть на исчезнувшем имени.
   */
  legacyRename: boolean;
}

export const migrations: Migration[] = [
  // 001 — базовые таблицы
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

  // 002 — полнотекстовый поиск по накопленному архиву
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
  // 003 — источник становится общим для всех групп поиска
  //
  // Раньше источник принадлежал одной группе, и один и тот же канал в трёх группах
  // означал бы три записи и три опроса Telegram. Теперь запись одна, а связь с
  // группами поиска живёт в отдельной таблице: канал читается один раз за тик,
  // а найденные сообщения прогоняются через правила каждой группы отдельно.
  //
  // Ссылки на `sources` и `matches` в новых таблицах указывают на итоговые имена,
  // которые появятся после переименования, — SQLite разрешает внешние ключи лениво.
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

  -- Одно и то же сообщение теперь может совпасть в нескольких группах поиска,
  -- и каждая должна получить свою карточку — ключ уникальности расширяется.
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

  // 004 — многопользовательский режим
  //
  // Данные привязываются к владельцу через группу поиска: она принадлежит
  // пользователю, а всё остальное (источники в ней, слова, совпадения) — уже
  // через неё. Сама запись источника остаётся общей: её читает один аккаунт
  // Telegram, и канал, интересный пятерым, опрашивается один раз.
  //
  // Существующие группы отдаются пользователю-заглушке без телеграм-аккаунта.
  // Первый, кто войдёт через бота, займёт эту запись и станет администратором,
  // так что уже настроенные группы поиска не потеряются.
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

  -- Приглашение одноразовое: код обменивается на аккаунт при первом /start.
  CREATE TABLE invites (
    code       TEXT PRIMARY KEY,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    used_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    used_at    INTEGER,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );

  -- В базе лежит только хэш токена: утечка таблицы не даёт войти под чужим именем.
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX idx_sessions_user ON sessions(user_id);

  -- Одноразовый код, который браузер показывает, а бот подтверждает.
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

  // 005 — подписки и наборы источников
  //
  // «Группа поиска» переименована в подписку: рядом появились наборы
  // источников, и два разных понятия со словом «группа» путались бы.
  //
  // Набор — именованный список каналов, который подключается к подписке живой
  // связью: источник, добавленный в набор позже, сам появляется во всех
  // подписках, где этот набор используется. Ради этого наборы и нужны.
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

  -- Признак того, что связь источника с подпиской пришла из набора, а не
  -- добавлена вручную: такие связи пересобираются вслед за набором.
  ALTER TABLE group_sources ADD COLUMN from_source_set_id INTEGER
    REFERENCES source_sets(id) ON DELETE SET NULL;
  `,
  },

  // 006. Пауза подписки без потери настроек.
  //
  // Пока подписка выключена, её источники не опрашиваются, и общий курсор
  // `last_seen_msg_id` остаётся на месте. Без отсечки при включении хлынул бы
  // весь backlog — причём непоследовательно: источник, общий с другой активной
  // подпиской, продолжает читаться и накопленного не даёт, а собственный
  // вываливает месяцы разом. `resumed_at` выравнивает поведение: считаем только
  // то, что опубликовано после возобновления.
  {
    legacyRename: false,
    sql: `
  ALTER TABLE subscriptions ADD COLUMN resumed_at INTEGER;
  `,
  },

  // 007. Публикация набора источников.
  //
  // Сами источники и так общие — таблица sources одна на приложение, и группа
  // читается из Telegram один раз независимо от числа подписчиков. Приватна
  // только видимость, поэтому для обмена достаточно флага: опубликованный
  // набор видят все, подключают по желанию, а состав правит только автор.
  {
    legacyRename: false,
    sql: `
  ALTER TABLE source_sets ADD COLUMN is_shared INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX idx_source_sets_shared ON source_sets(is_shared);
  `,
  },

  // 008. Участники подписки.
  //
  // Подписку ведёт владелец, а участник получает её как свою, но только на
  // чтение: видит ленту, источники и слова, править не может. Совпадения при
  // этом остаются одной общей записью — копий на каждого нет, поэтому всё
  // личное (прочитано, отправлено ли в Telegram) живёт в `member_matches`.
  //
  // Отсутствие строки там означает «прочитано и не требует уведомления»:
  // так всё накопленное до подключения для участника не считается новым, и
  // при вступлении не нужно ничего копировать.
  //
  // Настройки доставки (режим, тихие часы, сводка, пауза) у участника свои:
  // у него другой чат и, возможно, другой часовой пояс.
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

  // 009. Выдача данных внешним потребителям.
  //
  // Потребитель — отдельный сервис, который забирает посты подписки по HTTP.
  // Журнал уже есть: у каждой записи `matches` растущий id, поэтому отдельной
  // очереди нет. Потребитель хранит в match-feed курсор — id последнего
  // подтверждённого поста: от него зависит чистка архива. Токен лежит только
  // в виде SHA-256 и привязан к одной подписке.
  //
  // `origin` отличает стартовую выгрузку от живого опроса: старые посты
  // получают новые id, и потребителю полезно знать, что это не свежие новости.
  //
  // Глубина выгрузки (`backfill_days`) — свойство подписки, а её ход —
  // свойство связи с источником: выгрузка идёт постранично, и после перезапуска
  // должна продолжиться с места остановки. `backfill_upper_id` — курсор
  // источника на старте, до него читает выгрузка, а дальше — обычный опрос.
  //
  // `purged_through_id` — наибольший id, удалённый чисткой. По нему вернувшийся
  // потребитель узнаёт, что часть постов потеряна.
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
];
