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
  group_name: string;
  duplicate_count: number;
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export interface MatchPage {
  items: MatchView[];
  nextCursor: number | null;
}

export function queryMatches(filter: MatchFilter): MatchPage {
  const limit = Math.min(filter.limit ?? DEFAULT_LIMIT, MAX_LIMIT);
  const where: string[] = ['m.dup_of_match_id IS NULL', 'g.user_id = ?'];
  const params: unknown[] = [filter.userId];

  if (filter.subscriptionId !== undefined) {
    where.push('m.subscription_id = ?');
    params.push(filter.subscriptionId);
  }
  if (filter.sourceId !== undefined) {
    where.push('m.source_id = ?');
    params.push(filter.sourceId);
  }
  if (filter.unreadOnly) where.push('m.is_read = 0');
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

  const items = getDb()
    .prepare(
      `SELECT m.*,
              s.title AS source_title,
              s.username AS source_username,
              g.name AS group_name,
              (SELECT COUNT(*) FROM matches d WHERE d.dup_of_match_id = m.id) AS duplicate_count
         FROM matches m
         JOIN sources s ON s.id = m.source_id
         JOIN subscriptions g ON g.id = m.subscription_id
        WHERE ${where.join(' AND ')}
        ORDER BY m.id DESC
        LIMIT ?`,
    )
    .all(...params, limit + 1) as MatchView[];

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

export function duplicatesOf(matchId: number, userId: number): MatchView[] {
  return getDb()
    .prepare(
      `SELECT m.*, s.title AS source_title, s.username AS source_username,
              g.name AS group_name, 0 AS duplicate_count
         FROM matches m
         JOIN sources s ON s.id = m.source_id
         JOIN subscriptions g ON g.id = m.subscription_id
        WHERE m.dup_of_match_id = ? AND g.user_id = ?
        ORDER BY m.created_at`,
    )
    .all(matchId, userId) as MatchView[];
}

export interface Stats {
  unreadByGroup: Record<number, number>;
  unreadTotal: number;
}

export function unreadStats(userId: number): Stats {
  const rows = getDb()
    .prepare(
      `SELECT m.subscription_id AS gid, COUNT(*) AS n
         FROM matches m
         JOIN subscriptions g ON g.id = m.subscription_id
        WHERE m.is_read = 0 AND m.dup_of_match_id IS NULL AND g.user_id = ?
        GROUP BY m.subscription_id`,
    )
    .all(userId) as { gid: number; n: number }[];

  const unreadByGroup: Record<number, number> = {};
  let unreadTotal = 0;
  for (const row of rows) {
    unreadByGroup[row.gid] = row.n;
    unreadTotal += row.n;
  }
  return { unreadByGroup, unreadTotal };
}

const OWNED = `subscription_id IN (SELECT id FROM subscriptions WHERE user_id = ?)`;

export function markRead(matchId: number, userId: number): void {
  getDb()
    .prepare(`UPDATE matches SET is_read = 1 WHERE id = ? AND ${OWNED}`)
    .run(matchId, userId);
}

export function markAllRead(userId: number, subscriptionId?: number): number {
  const db = getDb();
  const result =
    subscriptionId === undefined
      ? db.prepare(`UPDATE matches SET is_read = 1 WHERE is_read = 0 AND ${OWNED}`).run(userId)
      : db
          .prepare(
            `UPDATE matches SET is_read = 1
              WHERE is_read = 0 AND subscription_id = ? AND ${OWNED}`,
          )
          .run(subscriptionId, userId);
  return result.changes;
}
