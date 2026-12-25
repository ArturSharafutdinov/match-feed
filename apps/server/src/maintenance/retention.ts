import { exportEnabled } from '../config.js';
import { getDb } from '../db/index.js';
import { listAllSubscriptions } from '../db/subscriptions.js';
import { slowestActiveCursor } from '../db/consumers.js';
import { nowSec } from '../db/types.js';

/**
 * Archive cleanup. A dozen news channels bloat the database within a couple of
 * months, so read matches older than the retention period are deleted. Unread
 * ones are never touched: the user has not seen them yet. That covers members
 * too: while any of them has not read a match it stays, even if the owner read it
 * long ago.
 *
 * A subscription with data consumers is measured differently: “read” in the feed
 * means nothing, and what holds back the cleanup is the cursor of the slowest
 * active consumer. Whatever it has not acknowledged stays until it is abandoned.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
let timer: NodeJS.Timeout | null = null;

export function startRetentionLoop(): void {
  if (timer) return;
  timer = setInterval(() => runRetention(), DAY_MS);
  timer.unref();
  runRetention();
}

export function runRetention(): number {
  const db = getDb();
  let removed = 0;

  for (const subscription of listAllSubscriptions()) {
    if (subscription.retention_days <= 0) continue;
    const cutoff = nowSec() - subscription.retention_days * 24 * 3600;

    const floor = exportEnabled() ? slowestActiveCursor(subscription.id) : null;
    const consumed = floor === null ? 'is_read = 1' : 'id <= ?';
    const params = floor === null ? [subscription.id, cutoff] : [subscription.id, cutoff, floor];

    // Duplicates are deleted by cascade with their original.
    const where = `subscription_id = ? AND dup_of_match_id IS NULL AND created_at < ?
            AND ${consumed}
            AND NOT EXISTS (SELECT 1 FROM member_matches mm
                             WHERE mm.match_id = matches.id AND mm.is_read = 0)`;

    removed += db.transaction(() => {
      const top = db.prepare(`SELECT MAX(id) AS id FROM matches WHERE ${where}`).get(...params) as {
        id: number | null;
      };
      const result = db.prepare(`DELETE FROM matches WHERE ${where}`).run(...params);

      // From this mark a returning consumer learns that some posts are lost.
      if (result.changes > 0 && top.id !== null) {
        db.prepare(
          'UPDATE subscriptions SET purged_through_id = MAX(purged_through_id, ?) WHERE id = ?',
        ).run(top.id, subscription.id);
      }
      return result.changes;
    })();
  }

  if (removed > 0) {
    console.log(`[retention] removed ${removed} old matches`);
    db.exec('VACUUM');
  }
  return removed;
}
