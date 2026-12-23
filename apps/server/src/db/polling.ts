import { getDb, type DB } from './index.js';
import { nowSec, type SourceRow } from './types.js';

/** The polling schedule: whom to check, when, and how the check went. */

/**
 * Sources due for a check: resolved, scheduled by now and needed by at least one
 * active subscription. Each appears once, however many subscriptions use it.
 */
export function dueSources(db: DB = getDb()): SourceRow[] {
  return db
    .prepare(
      `SELECT DISTINCT s.* FROM sources s
         JOIN subscription_sources bind ON bind.source_id = s.id
         JOIN subscriptions sub ON sub.id = bind.subscription_id
        WHERE bind.enabled = 1
          AND sub.enabled = 1
          AND s.status = 'ok'
          AND s.tg_peer_id IS NOT NULL
          AND s.next_check_at <= ?
        ORDER BY s.next_check_at`,
    )
    .all(nowSec()) as SourceRow[];
}

/**
 * The interval of a source is the shortest among the subscriptions using it: if a
 * news one needs a check every minute, a flea-market one set to an hour must not
 * slow it down.
 */
export function pollIntervalFor(sourceId: number, db: DB = getDb()): number | null {
  const row = db
    .prepare(
      `SELECT MIN(sub.poll_interval_sec) AS interval
         FROM subscription_sources bind
         JOIN subscriptions sub ON sub.id = bind.subscription_id
        WHERE bind.source_id = ? AND bind.enabled = 1 AND sub.enabled = 1`,
    )
    .get(sourceId) as { interval: number | null };
  return row.interval;
}

export function scheduleNextCheck(source: SourceRow, intervalSec: number, db: DB = getDb()): void {
  // Jitter spreads sources over time so that they do not reach the queue in bursts.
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
