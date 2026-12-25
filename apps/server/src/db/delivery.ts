import { getDb, type DB } from './index.js';
import { nowSec, type MatchRow } from './types.js';

/**
 * What has been sent to whom. For the owner it is recorded on the match itself,
 * for a member in `member_matches`, their personal “read” and “already sent”.
 */

/**
 * New matches a subscription produced in the last hour. Cross-posts and loaded
 * history do not count: neither would have been sent.
 */
export function recentMatchCount(subscriptionId: number, db: DB = getDb()): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM matches
        WHERE subscription_id = ? AND dup_of_match_id IS NULL AND origin <> 'backfill'
          AND created_at >= ?`,
    )
    .get(subscriptionId, nowSec() - 3600) as { n: number };
  return row.n;
}

export function switchToDigest(subscriptionId: number, db: DB = getDb()): void {
  db.prepare("UPDATE subscriptions SET delivery_mode = 'digest' WHERE id = ?").run(subscriptionId);
}

export function switchMemberToDigest(memberId: number, db: DB = getDb()): void {
  db.prepare("UPDATE subscription_members SET delivery_mode = 'digest' WHERE id = ?").run(memberId);
}

export function markNotified(matchIds: number[], db: DB = getDb()): void {
  if (matchIds.length === 0) return;
  const placeholders = matchIds.map(() => '?').join(',');
  db.prepare(`UPDATE matches SET notified_at = ? WHERE id IN (${placeholders})`).run(
    nowSec(),
    ...matchIds,
  );
}

/** Matches the owner has not been notified about. */
export function pendingMatches(subscriptionId: number, db: DB = getDb()): MatchRow[] {
  return db
    .prepare(
      `SELECT * FROM matches
        WHERE subscription_id = ? AND notified_at IS NULL AND dup_of_match_id IS NULL
        ORDER BY created_at`,
    )
    .all(subscriptionId) as MatchRow[];
}

export function recordForMember(
  memberId: number,
  matchId: number,
  state: { read: boolean; notified: boolean },
  db: DB = getDb(),
): void {
  db.prepare(
    `INSERT INTO member_matches (member_id, match_id, is_read, notified_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (member_id, match_id) DO NOTHING`,
  ).run(memberId, matchId, state.read ? 1 : 0, state.notified ? nowSec() : null);
}

export function markMemberNotified(memberId: number, matchIds: number[], db: DB = getDb()): void {
  if (matchIds.length === 0) return;
  const placeholders = matchIds.map(() => '?').join(',');
  db.prepare(
    `UPDATE member_matches SET notified_at = ?
      WHERE member_id = ? AND match_id IN (${placeholders})`,
  ).run(nowSec(), memberId, ...matchIds);
}

/** Matches the member has not been notified about. */
export function pendingForMember(memberId: number, db: DB = getDb()): MatchRow[] {
  return db
    .prepare(
      `SELECT m.* FROM member_matches mm
         JOIN matches m ON m.id = mm.match_id
        WHERE mm.member_id = ? AND mm.notified_at IS NULL AND m.dup_of_match_id IS NULL
        ORDER BY m.created_at`,
    )
    .all(memberId) as MatchRow[];
}
