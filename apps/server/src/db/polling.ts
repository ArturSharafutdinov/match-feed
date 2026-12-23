import { getDb, type DB } from './index.js';
import { nowSec, type SourceRow } from './types.js';

/** Очередь опроса: кого и когда проверять и чем кончилась проверка. */

/**
 * Источники, которым пора на проверку: резолвлены, подошли по расписанию и
 * нужны хотя бы одной включённой группе поиска. Каждый попадает в выборку один
 * раз, сколько бы групп его ни использовало.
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
 * Интервал опроса источника — минимальный среди групп, которые его используют:
 * если новостной группе нужна проверка раз в минуту, барахолка с интервалом в
 * час не должна её тормозить.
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
