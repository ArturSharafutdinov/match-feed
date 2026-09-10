import { getDb, type DB } from './index.js';
import {
  nowSec,
  type BoundSource,
  type KeywordRow,
  type MatchRow,
  type SearchGroupRow,
  type SourceRow,
} from './types.js';

/** Все группы поиска всех пользователей — только для поллера и обслуживания. */
export function listAllSearchGroups(db: DB = getDb()): SearchGroupRow[] {
  return db.prepare('SELECT * FROM search_groups ORDER BY created_at').all() as SearchGroupRow[];
}

export function listSearchGroups(userId: number, db: DB = getDb()): SearchGroupRow[] {
  return db
    .prepare('SELECT * FROM search_groups WHERE user_id = ? ORDER BY created_at')
    .all(userId) as SearchGroupRow[];
}

export function getSearchGroup(id: number, db: DB = getDb()): SearchGroupRow | undefined {
  return db.prepare('SELECT * FROM search_groups WHERE id = ?').get(id) as
    | SearchGroupRow
    | undefined;
}

/**
 * Группа поиска, если она принадлежит этому пользователю.
 *
 * Единственная точка проверки владения в HTTP-слое: всё остальное (источники,
 * слова, совпадения) висит на группе, поэтому проверять достаточно её.
 */
export function getOwnedSearchGroup(
  id: number,
  userId: number,
  db: DB = getDb(),
): SearchGroupRow | undefined {
  return db
    .prepare('SELECT * FROM search_groups WHERE id = ? AND user_id = ?')
    .get(id, userId) as SearchGroupRow | undefined;
}

/** Связь источника с группой, если группа принадлежит этому пользователю. */
export function getOwnedBinding(
  bindingId: number,
  userId: number,
  db: DB = getDb(),
): BoundSource | undefined {
  return db
    .prepare(
      `SELECT ${BOUND_SOURCE_COLUMNS}
         FROM group_sources gs
         JOIN sources s ON s.id = gs.source_id
         JOIN search_groups g ON g.id = gs.search_group_id
        WHERE gs.id = ? AND g.user_id = ?`,
    )
    .get(bindingId, userId) as BoundSource | undefined;
}

const BOUND_SOURCE_COLUMNS = `
  s.*,
  gs.id AS binding_id,
  gs.search_group_id AS search_group_id,
  gs.source_id AS source_id,
  gs.enabled AS enabled,
  gs.use_own_keywords_only AS use_own_keywords_only,
  gs.backfill_pending AS backfill_pending`;

/** Источники, привязанные к группе поиска, вместе с настройками привязки. */
export function listSources(searchGroupId: number, db: DB = getDb()): BoundSource[] {
  return db
    .prepare(
      `SELECT ${BOUND_SOURCE_COLUMNS}
         FROM group_sources gs
         JOIN sources s ON s.id = gs.source_id
        WHERE gs.search_group_id = ?
        ORDER BY gs.created_at`,
    )
    .all(searchGroupId) as BoundSource[];
}

/**
 * Источники, которые пользователь уже добавлял хотя бы в одну свою группу.
 *
 * Запись источника общая для всех пользователей, но список намеренно
 * ограничен своими: иначе он показывал бы, за чем следят другие.
 */
export function listUserSources(
  userId: number,
  db: DB = getDb(),
): (SourceRow & { group_names: string })[] {
  return db
    .prepare(
      `SELECT s.*,
              COALESCE(GROUP_CONCAT(g.name, ', '), '') AS group_names
         FROM sources s
         JOIN group_sources gs ON gs.source_id = s.id
         JOIN search_groups g ON g.id = gs.search_group_id
        WHERE g.user_id = ?
        GROUP BY s.id
        ORDER BY s.created_at`,
    )
    .all(userId) as (SourceRow & { group_names: string })[];
}

/** Источник виден пользователю, только если он есть хотя бы в одной его группе. */
export function userCanUseSource(userId: number, sourceId: number, db: DB = getDb()): boolean {
  const row = db
    .prepare(
      `SELECT 1 AS ok FROM group_sources gs
         JOIN search_groups g ON g.id = gs.search_group_id
        WHERE gs.source_id = ? AND g.user_id = ?
        LIMIT 1`,
    )
    .get(sourceId, userId);
  return Boolean(row);
}

export function getSource(id: number, db: DB = getDb()): SourceRow | undefined {
  return db.prepare('SELECT * FROM sources WHERE id = ?').get(id) as SourceRow | undefined;
}

export function getBoundSource(
  bindingId: number,
  db: DB = getDb(),
): BoundSource | undefined {
  return db
    .prepare(
      `SELECT ${BOUND_SOURCE_COLUMNS}
         FROM group_sources gs
         JOIN sources s ON s.id = gs.source_id
        WHERE gs.id = ?`,
    )
    .get(bindingId) as BoundSource | undefined;
}

/** Привязки источника ко всем группам поиска, где он включён и группа активна. */
export function activeBindings(sourceId: number, db: DB = getDb()): BoundSource[] {
  return db
    .prepare(
      `SELECT ${BOUND_SOURCE_COLUMNS}
         FROM group_sources gs
         JOIN sources s ON s.id = gs.source_id
         JOIN search_groups g ON g.id = gs.search_group_id
        WHERE gs.source_id = ? AND gs.enabled = 1 AND g.enabled = 1`,
    )
    .all(sourceId) as BoundSource[];
}

/** Существующий источник с таким же публичным адресом, если он уже заведён. */
export function findSourceByUsername(username: string, db: DB = getDb()): SourceRow | undefined {
  return db
    .prepare('SELECT * FROM sources WHERE username = ? COLLATE NOCASE')
    .get(username) as SourceRow | undefined;
}

export function linkSource(
  searchGroupId: number,
  sourceId: number,
  options: { backfill: boolean },
  db: DB = getDb(),
): number {
  const info = db
    .prepare(
      `INSERT INTO group_sources (search_group_id, source_id, backfill_pending, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (search_group_id, source_id) DO NOTHING`,
    )
    .run(searchGroupId, sourceId, options.backfill ? 1 : 0, nowSec());

  if (info.changes > 0) return Number(info.lastInsertRowid);

  const existing = db
    .prepare('SELECT id FROM group_sources WHERE search_group_id = ? AND source_id = ?')
    .get(searchGroupId, sourceId) as { id: number };
  return existing.id;
}

/**
 * Отвязывает источник от группы поиска вместе с её совпадениями и локальными
 * словами. Сам источник удаляется, только если его больше никто не использует —
 * иначе отвязка от одной группы сломала бы остальные.
 */
export function unlinkSource(bindingId: number, db: DB = getDb()): void {
  const binding = db
    .prepare('SELECT search_group_id, source_id FROM group_sources WHERE id = ?')
    .get(bindingId) as { search_group_id: number; source_id: number } | undefined;
  if (!binding) return;

  const run = db.transaction(() => {
    db.prepare('DELETE FROM matches WHERE search_group_id = ? AND source_id = ?').run(
      binding.search_group_id,
      binding.source_id,
    );
    db.prepare('DELETE FROM keywords WHERE search_group_id = ? AND source_id = ?').run(
      binding.search_group_id,
      binding.source_id,
    );
    db.prepare('DELETE FROM group_sources WHERE id = ?').run(bindingId);

    const remaining = db
      .prepare('SELECT COUNT(*) AS n FROM group_sources WHERE source_id = ?')
      .get(binding.source_id) as { n: number };
    if (remaining.n === 0) {
      db.prepare('DELETE FROM sources WHERE id = ?').run(binding.source_id);
    }
  });

  run();
}

export function clearBackfill(bindingId: number, db: DB = getDb()): void {
  db.prepare('UPDATE group_sources SET backfill_pending = 0 WHERE id = ?').run(bindingId);
}

/**
 * Источники, которым пора на проверку: резолвлены, подошли по расписанию и
 * нужны хотя бы одной включённой группе поиска. Каждый попадает в выборку один
 * раз, сколько бы групп его ни использовало.
 */
export function dueSources(db: DB = getDb()): SourceRow[] {
  return db
    .prepare(
      `SELECT DISTINCT s.* FROM sources s
         JOIN group_sources gs ON gs.source_id = s.id
         JOIN search_groups g ON g.id = gs.search_group_id
        WHERE gs.enabled = 1
          AND g.enabled = 1
          AND s.status = 'ok'
          AND s.tg_peer_id IS NOT NULL
          AND s.next_check_at <= ?
        ORDER BY s.next_check_at`,
    )
    .all(nowSec()) as SourceRow[];
}

/**
 * Интервал опроса источника — минимальный среди групп, которые его используют:
 * если новостной группе нужна проверка раз в минуту, барахолка с интервалом в
 * час не должна её тормозить.
 */
export function pollIntervalFor(sourceId: number, db: DB = getDb()): number | null {
  const row = db
    .prepare(
      `SELECT MIN(g.poll_interval_sec) AS interval
         FROM group_sources gs
         JOIN search_groups g ON g.id = gs.search_group_id
        WHERE gs.source_id = ? AND gs.enabled = 1 AND g.enabled = 1`,
    )
    .get(sourceId) as { interval: number | null };
  return row.interval;
}

export function listKeywords(searchGroupId: number, db: DB = getDb()): KeywordRow[] {
  return db
    .prepare('SELECT * FROM keywords WHERE search_group_id = ? ORDER BY created_at')
    .all(searchGroupId) as KeywordRow[];
}

export function scheduleNextCheck(source: SourceRow, intervalSec: number, db: DB = getDb()): void {
  // Джиттер разводит источники по времени, чтобы очередь не получала их пачкой.
  const jitter = Math.floor(Math.random() * Math.max(5, intervalSec * 0.1));
  db.prepare('UPDATE sources SET last_checked_at = ?, next_check_at = ? WHERE id = ?').run(
    nowSec(),
    nowSec() + intervalSec + jitter,
    source.id,
  );
}

export function markSourceError(id: number, message: string, db: DB = getDb()): void {
  db.prepare('UPDATE sources SET last_error = ? WHERE id = ?').run(message, id);
}

export function advanceLastSeen(id: number, messageId: number, db: DB = getDb()): void {
  db.prepare(
    'UPDATE sources SET last_seen_msg_id = MAX(last_seen_msg_id, ?), last_error = NULL WHERE id = ?',
  ).run(messageId, id);
}

export interface MatchInsert {
  searchGroupId: number;
  sourceId: number;
  tgMessageId: number;
  text: string;
  textHash: string;
  messageDate: number;
  link: string;
  matchedTerms: string[];
  senderTitle: string | null;
  hasMedia: boolean;
  dupOfMatchId: number | null;
}

/** Возвращает id вставленной записи или null, если сообщение уже записано в этой группе. */
export function insertMatch(input: MatchInsert, db: DB = getDb()): number | null {
  const result = db
    .prepare(
      `INSERT INTO matches
         (search_group_id, source_id, tg_message_id, text, text_hash, message_date, link,
          matched_terms, sender_title, has_media, dup_of_match_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (search_group_id, source_id, tg_message_id) DO NOTHING`,
    )
    .run(
      input.searchGroupId,
      input.sourceId,
      input.tgMessageId,
      input.text,
      input.textHash,
      input.messageDate,
      input.link,
      JSON.stringify(input.matchedTerms),
      input.senderTitle,
      input.hasMedia ? 1 : 0,
      input.dupOfMatchId,
      nowSec(),
    );

  return result.changes > 0 ? Number(result.lastInsertRowid) : null;
}

/**
 * Ищет оригинал того же поста в этой группе поиска внутри окна схлопывания.
 * Так одна новость из десяти каналов даёт одну карточку, а не десять.
 */
export function findCrossPostOriginal(
  searchGroupId: number,
  textHash: string,
  windowHours: number,
  db: DB = getDb(),
): MatchRow | undefined {
  if (windowHours <= 0) return undefined;
  return db
    .prepare(
      `SELECT * FROM matches
        WHERE search_group_id = ?
          AND text_hash = ?
          AND dup_of_match_id IS NULL
          AND created_at >= ?
        ORDER BY created_at
        LIMIT 1`,
    )
    .get(searchGroupId, textHash, nowSec() - windowHours * 3600) as MatchRow | undefined;
}

export function getMatch(id: number, db: DB = getDb()): MatchRow | undefined {
  return db.prepare('SELECT * FROM matches WHERE id = ?').get(id) as MatchRow | undefined;
}

export function countDuplicates(matchId: number, db: DB = getDb()): number {
  const row = db
    .prepare('SELECT COUNT(*) AS n FROM matches WHERE dup_of_match_id = ?')
    .get(matchId) as { n: number };
  return row.n;
}
