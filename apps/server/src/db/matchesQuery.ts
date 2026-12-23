import { getDb } from './index.js';
import type { MatchRow } from './types.js';

export interface MatchFilter {
  /** Обязателен: лента никогда не должна показывать чужие совпадения. */
  userId: number;
  subscriptionId?: number;
  sourceId?: number;
  unreadOnly?: boolean;
  /** Полнотекстовый запрос по накопленному архиву. */
  query?: string;
  /** Границы по дате самого сообщения, unix-секунды. */
  from?: number;
  to?: number;
  cursor?: number;
  limit?: number;
}

export interface MatchView extends MatchRow {
  source_title: string | null;
  source_username: string | null;
  subscription_name: string;
  duplicate_count: number;
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export interface MatchPage {
  items: MatchView[];
  nextCursor: number | null;
}

/**
 * Прочитано ли совпадение для этого зрителя.
 *
 * У владельца это флаг самой записи, у участника — личная строка в
 * `member_matches`. Строки нет — значит, совпадение накопилось до его
 * подключения (или пока подписка была у него заглушена) и новым не считается.
 */
const VIEWER_READ = 'CASE WHEN sub.user_id = ? THEN m.is_read ELSE COALESCE(mm.is_read, 1) END';

export function queryMatches(filter: MatchFilter): MatchPage {
  const limit = Math.min(filter.limit ?? DEFAULT_LIMIT, MAX_LIMIT);

  // Порядок параметров повторяет порядок вхождения в SQL: сначала список
  // выбора и соединение, затем условия.
  const params: unknown[] = [filter.userId, filter.userId];
  const where: string[] = ['m.dup_of_match_id IS NULL', '(sub.user_id = ? OR sm.id IS NOT NULL)'];
  params.push(filter.userId);

  if (filter.subscriptionId !== undefined) {
    where.push('m.subscription_id = ?');
    params.push(filter.subscriptionId);
  }
  if (filter.sourceId !== undefined) {
    where.push('m.source_id = ?');
    params.push(filter.sourceId);
  }
  if (filter.unreadOnly) {
    where.push(`(${VIEWER_READ}) = 0`);
    params.push(filter.userId);
  }
  if (filter.from !== undefined) {
    where.push('m.message_date >= ?');
    params.push(filter.from);
  }
  if (filter.to !== undefined) {
    where.push('m.message_date <= ?');
    params.push(filter.to);
  }
  if (filter.cursor !== undefined) {
    where.push('m.id < ?');
    params.push(filter.cursor);
  }

  const fts = ftsExpression(filter.query);
  if (fts) {
    where.push('m.id IN (SELECT rowid FROM matches_fts WHERE matches_fts MATCH ?)');
    params.push(fts);
  }

  const rows = getDb()
    .prepare(
      `SELECT m.*,
              (${VIEWER_READ}) AS viewer_read,
              s.title AS source_title,
              s.username AS source_username,
              sub.name AS subscription_name,
              (SELECT COUNT(*) FROM matches d WHERE d.dup_of_match_id = m.id) AS duplicate_count
         FROM matches m
         JOIN sources s ON s.id = m.source_id
         JOIN subscriptions sub ON sub.id = m.subscription_id
         LEFT JOIN subscription_members sm
                ON sm.subscription_id = sub.id AND sm.user_id = ?
         LEFT JOIN member_matches mm
                ON mm.member_id = sm.id AND mm.match_id = m.id
        WHERE ${where.join(' AND ')}
        ORDER BY m.id DESC
        LIMIT ?`,
    )
    .all(...params, limit + 1) as (MatchView & { viewer_read: number })[];

  const items = rows.map(({ viewer_read: viewerRead, ...rest }) => ({
    ...rest,
    is_read: viewerRead,
  }));

  const page = items.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page,
    nextCursor: items.length > limit && last ? last.id : null,
  };
}

/**
 * Пользовательский текст в синтаксис FTS5.
 *
 * Спецсимволы вырезаем, а не экранируем: строка поиска — это поле для слов,
 * и падать с ошибкой синтаксиса на кавычке в запросе она не должна.
 */
function ftsExpression(query: string | undefined): string | null {
  if (!query) return null;
  const terms = query
    .replace(/["'()*:^-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (terms.length === 0) return null;
  return terms.map((term) => `"${term}"`).join(' AND ');
}

/** Доступ к подписке на чтение: своя либо та, в которой пользователь участник. */
const READABLE = `(sub.user_id = ? OR EXISTS (
  SELECT 1 FROM subscription_members sm WHERE sm.subscription_id = sub.id AND sm.user_id = ?))`;

export function duplicatesOf(matchId: number, userId: number): MatchView[] {
  return getDb()
    .prepare(
      `SELECT m.*, s.title AS source_title, s.username AS source_username,
              sub.name AS subscription_name, 0 AS duplicate_count
         FROM matches m
         JOIN sources s ON s.id = m.source_id
         JOIN subscriptions sub ON sub.id = m.subscription_id
        WHERE m.dup_of_match_id = ? AND ${READABLE}
        ORDER BY m.created_at`,
    )
    .all(matchId, userId, userId) as MatchView[];
}

export interface Stats {
  unreadBySubscription: Record<number, number>;
  unreadTotal: number;
}

export function unreadStats(userId: number): Stats {
  const db = getDb();

  const own = db
    .prepare(
      `SELECT m.subscription_id AS gid, COUNT(*) AS n
         FROM matches m
         JOIN subscriptions sub ON sub.id = m.subscription_id
        WHERE m.is_read = 0 AND m.dup_of_match_id IS NULL AND sub.user_id = ?
        GROUP BY m.subscription_id`,
    )
    .all(userId) as { gid: number; n: number }[];

  // У участника непрочитанное считается по его личным строкам, а не по флагу владельца.
  const shared = db
    .prepare(
      `SELECT sm.subscription_id AS gid, COUNT(*) AS n
         FROM member_matches mm
         JOIN subscription_members sm ON sm.id = mm.member_id
         JOIN matches m ON m.id = mm.match_id
        WHERE sm.user_id = ? AND mm.is_read = 0 AND m.dup_of_match_id IS NULL
        GROUP BY sm.subscription_id`,
    )
    .all(userId) as { gid: number; n: number }[];

  const unreadBySubscription: Record<number, number> = {};
  let unreadTotal = 0;
  for (const row of [...own, ...shared]) {
    unreadBySubscription[row.gid] = row.n;
    unreadTotal += row.n;
  }
  return { unreadBySubscription, unreadTotal };
}

const OWNED = `subscription_id IN (SELECT id FROM subscriptions WHERE user_id = ?)`;
const MY_MEMBERSHIPS = `member_id IN (SELECT id FROM subscription_members WHERE user_id = ?)`;

export function markRead(matchId: number, userId: number): void {
  const db = getDb();
  db.prepare(`UPDATE matches SET is_read = 1 WHERE id = ? AND ${OWNED}`).run(matchId, userId);
  db.prepare(`UPDATE member_matches SET is_read = 1 WHERE match_id = ? AND ${MY_MEMBERSHIPS}`).run(
    matchId,
    userId,
  );
}

/** Обратное действие к `markRead`: у того же зрителя запись снова новая. */
export function markUnread(matchId: number, userId: number): void {
  const db = getDb();
  db.prepare(`UPDATE matches SET is_read = 0 WHERE id = ? AND ${OWNED}`).run(matchId, userId);
  db.prepare(`UPDATE member_matches SET is_read = 0 WHERE match_id = ? AND ${MY_MEMBERSHIPS}`).run(
    matchId,
    userId,
  );
}

/** Совпадение, если пользователю оно доступно: из своей подписки или общей. */
export function readableMatch(matchId: number, userId: number): MatchRow | undefined {
  return getDb()
    .prepare(
      `SELECT m.* FROM matches m
         JOIN subscriptions sub ON sub.id = m.subscription_id
        WHERE m.id = ? AND ${READABLE}`,
    )
    .get(matchId, userId, userId) as MatchRow | undefined;
}

export function markAllRead(userId: number, subscriptionId?: number): number {
  const db = getDb();

  if (subscriptionId === undefined) {
    const own = db
      .prepare(`UPDATE matches SET is_read = 1 WHERE is_read = 0 AND ${OWNED}`)
      .run(userId);
    const shared = db
      .prepare(`UPDATE member_matches SET is_read = 1 WHERE is_read = 0 AND ${MY_MEMBERSHIPS}`)
      .run(userId);
    return own.changes + shared.changes;
  }

  const own = db
    .prepare(
      `UPDATE matches SET is_read = 1
        WHERE is_read = 0 AND subscription_id = ? AND ${OWNED}`,
    )
    .run(subscriptionId, userId);
  const shared = db
    .prepare(
      `UPDATE member_matches SET is_read = 1
        WHERE is_read = 0
          AND member_id IN (SELECT id FROM subscription_members
                             WHERE user_id = ? AND subscription_id = ?)`,
    )
    .run(userId, subscriptionId);
  return own.changes + shared.changes;
}
