import type { Match, MatchPage as ApiMatchPage, Stats } from '../../../../shared/api.js';
import { getDb } from './index.js';
import type { MatchRow } from './types.js';
import { normalizeTerm } from '../matching/normalize.js';

export interface MatchFilter {
  /** Required: the feed must never show other people’s matches. */
  userId: number;
  subscriptionId?: number;
  sourceId?: number;
  unreadOnly?: boolean;
  /** Full-text query over the collected archive. */
  query?: string;
  /** Bounds on the date of the message itself, in Unix seconds. */
  from?: number;
  to?: number;
  /** `nextCursor` of the previous page. */
  cursor?: string;
  limit?: number;
}

export interface MatchView extends MatchRow, Match {}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export interface MatchPage extends ApiMatchPage {
  items: MatchView[];
  nextCursor: string | null;
}

/**
 * Whether a match is read for this viewer.
 *
 * For the owner it is the flag on the record, for a member their own row in
 * `member_matches`. No row means the match piled up before they joined (or while
 * they had the subscription muted) and does not count as new.
 */
const VIEWER_READ = 'CASE WHEN sub.user_id = ? THEN m.is_read ELSE COALESCE(mm.is_read, 1) END';

export function queryMatches(filter: MatchFilter): MatchPage {
  const limit = Math.min(filter.limit ?? DEFAULT_LIMIT, MAX_LIMIT);

  // Parameters follow the order of placeholders in the SQL: the select list and
  // the join first, then the conditions.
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
    // The position itself rather than the id of a row, which may be gone by now.
    where.push('(m.message_date, m.id) < (?, ?)');
    params.push(...filter.cursor.split('.').map(Number));
  }

  const fts = ftsExpression(filter.query);
  if (fts) {
    where.push('m.id IN (SELECT rowid FROM matches_fts WHERE matches_fts MATCH ?)');
    params.push(fts);
  }
  for (const term of exactTerms(filter.query)) {
    where.push('has_term(m.text, ?)');
    params.push(term);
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
        ORDER BY m.message_date DESC, m.id DESC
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
    nextCursor: items.length > limit && last ? `${last.message_date}.${last.id}` : null,
  };
}

/**
 * Turns user input into FTS5 syntax.
 *
 * Special characters are dropped rather than escaped: the search box is for
 * words and must not fail with a syntax error on a quote.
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

/**
 * The words of a query that the full-text index cannot tell apart: it reads “C”,
 * “C++” and “C#” as one. The rows it finds are checked again for these.
 */
function exactTerms(query: string | undefined): string[] {
  return (query ?? '')
    .split(/\s+/)
    .map(normalizeTerm)
    .filter((term) => /[+#]|^\p{L}$/u.test(term));
}

/** Read access to a subscription: one’s own, or one the user is a member of. */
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

export function unreadStats(userId: number): Pick<Stats, 'unreadBySubscription' | 'unreadTotal'> {
  const db = getDb();

  const own = db
    .prepare(
      `SELECT m.subscription_id AS subscription_id, COUNT(*) AS n
         FROM matches m
         JOIN subscriptions sub ON sub.id = m.subscription_id
        WHERE m.is_read = 0 AND m.dup_of_match_id IS NULL AND sub.user_id = ?
        GROUP BY m.subscription_id`,
    )
    .all(userId) as { subscription_id: number; n: number }[];

  // A member’s unread count comes from their own rows, not from the owner’s flag.
  const shared = db
    .prepare(
      `SELECT sm.subscription_id AS subscription_id, COUNT(*) AS n
         FROM member_matches mm
         JOIN subscription_members sm ON sm.id = mm.member_id
         JOIN matches m ON m.id = mm.match_id
        WHERE sm.user_id = ? AND mm.is_read = 0 AND m.dup_of_match_id IS NULL
        GROUP BY sm.subscription_id`,
    )
    .all(userId) as { subscription_id: number; n: number }[];

  const unreadBySubscription: Record<number, number> = {};
  let unreadTotal = 0;
  for (const row of [...own, ...shared]) {
    unreadBySubscription[row.subscription_id] = row.n;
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

/** The reverse of `markRead`: the record is new again for the same viewer. */
export function markUnread(matchId: number, userId: number): void {
  const db = getDb();
  db.prepare(`UPDATE matches SET is_read = 0 WHERE id = ? AND ${OWNED}`).run(matchId, userId);
  db.prepare(`UPDATE member_matches SET is_read = 0 WHERE match_id = ? AND ${MY_MEMBERSHIPS}`).run(
    matchId,
    userId,
  );
}

/** The match, if the user may see it: from their own or a shared subscription. */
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
