import { getDb, type DB } from './index.js';
import { nowSec, type MatchOrigin, type MatchRow } from './types.js';

/** Writing matches and finding one; the feed queries are in matchesQuery.ts. */

export interface MatchInsert {
  subscriptionId: number;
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
  /** Regular polling by default. */
  origin?: MatchOrigin;
  /** A backfilled post is not new: it shows as read in the feed. */
  isRead?: boolean;
}

/** Returns the new id, or null if the subscription already has this message. */
export function insertMatch(input: MatchInsert, db: DB = getDb()): number | null {
  const result = db
    .prepare(
      `INSERT INTO matches
         (subscription_id, source_id, tg_message_id, text, text_hash, message_date, link,
          matched_terms, sender_title, has_media, dup_of_match_id, origin, is_read, notified_at,
          created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (subscription_id, source_id, tg_message_id) DO NOTHING`,
    )
    .run(
      input.subscriptionId,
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
      input.origin ?? 'live',
      input.isRead ? 1 : 0,
      // History is for the feed only: it counts as sent, or a digest would pick it up.
      input.origin === 'backfill' ? nowSec() : null,
      nowSec(),
    );

  return result.changes > 0 ? Number(result.lastInsertRowid) : null;
}

/**
 * Finds the original of the same post in this subscription within the merge
 * window, so that one story from ten channels gives one card, not ten.
 *
 * The window is normally counted from the time of writing. Backfilled posts are
 * all written now, so for them `referenceDate` (the publication date) is passed
 * and the window is counted by message dates: otherwise a repeat from a week ago
 * would count as a duplicate.
 */
export function findCrossPostOriginal(
  subscriptionId: number,
  textHash: string,
  windowHours: number,
  referenceDate: number | null = null,
  db: DB = getDb(),
): MatchRow | undefined {
  if (windowHours <= 0) return undefined;

  if (referenceDate !== null) {
    const span = windowHours * 3600;
    return db
      .prepare(
        `SELECT * FROM matches
          WHERE subscription_id = ?
            AND text_hash = ?
            AND dup_of_match_id IS NULL
            AND message_date BETWEEN ? AND ?
          ORDER BY message_date
          LIMIT 1`,
      )
      .get(subscriptionId, textHash, referenceDate - span, referenceDate + span) as
      MatchRow | undefined;
  }

  return db
    .prepare(
      `SELECT * FROM matches
        WHERE subscription_id = ?
          AND text_hash = ?
          AND dup_of_match_id IS NULL
          AND created_at >= ?
        ORDER BY created_at
        LIMIT 1`,
    )
    .get(subscriptionId, textHash, nowSec() - windowHours * 3600) as MatchRow | undefined;
}

export function getMatch(id: number, db: DB = getDb()): MatchRow | undefined {
  return db.prepare('SELECT * FROM matches WHERE id = ?').get(id) as MatchRow | undefined;
}

/**
 * Deletes the matches a subscription got from a source, for when the source is
 * removed from it. The highest id among them is remembered like a retention
 * purge, so that a consumer which had not read that far is told about the gap.
 */
export function deleteSourceMatches(
  subscriptionId: number,
  sourceId: number,
  db: DB = getDb(),
): void {
  // Duplicates from other sources go by cascade with their original.
  const { highest } = db
    .prepare(
      `SELECT MAX(id) AS highest FROM matches
        WHERE subscription_id = ?
          AND (source_id = ?
               OR dup_of_match_id IN
                  (SELECT id FROM matches WHERE subscription_id = ? AND source_id = ?))`,
    )
    .get(subscriptionId, sourceId, subscriptionId, sourceId) as { highest: number | null };
  if (highest === null) return;

  db.prepare('DELETE FROM matches WHERE subscription_id = ? AND source_id = ?').run(
    subscriptionId,
    sourceId,
  );
  db.prepare(
    'UPDATE subscriptions SET purged_through_id = MAX(purged_through_id, ?) WHERE id = ?',
  ).run(highest, subscriptionId);
}
