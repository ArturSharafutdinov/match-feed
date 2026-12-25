import { exportEnabled } from '../config.js';
import type { BackfillProgress } from '../../../../shared/api.js';
import { getDb, type DB } from './index.js';
import { getSubscription } from './subscriptions.js';

/**
 * Progress of the history backfill. It goes page by page and has to survive a
 * restart, so its state lives in the link between a subscription and a source,
 * not in memory: after a restart reading resumes from the last id.
 */

/**
 * Queues a backfill for the links that never had one or where it failed. Needed
 * when a subscription gets a consumer, or the depth is set after its sources
 * were added. Links already loaded are left alone.
 */
export function queueBackfill(subscriptionId: number, db: DB = getDb()): number {
  const subscription = getSubscription(subscriptionId, db);
  if (!exportEnabled() || !subscription || subscription.backfill_days <= 0) return 0;

  return db
    .prepare(
      `UPDATE subscription_sources
          SET backfill_state = 'pending', catch_up_pending = 0, backfill_error = NULL,
              backfill_min_id = 0, backfill_upper_id = 0, backfill_loaded = 0,
              backfill_reached = NULL
        WHERE subscription_id = ? AND backfill_state IN ('none', 'failed')`,
    )
    .run(subscriptionId).changes;
}

/**
 * The link whose next page is due. Started ones come first, so sources are
 * loaded one at a time rather than all bit by bit. A source that is not resolved
 * yet or is closed waits: there is nothing to read it with.
 */
export function nextBackfillBindingId(db: DB = getDb()): number | undefined {
  const row = db
    .prepare(
      `SELECT bind.id AS id
         FROM subscription_sources bind
         JOIN sources s ON s.id = bind.source_id
         JOIN subscriptions sub ON sub.id = bind.subscription_id
        WHERE bind.backfill_state IN ('pending', 'running')
          AND bind.enabled = 1
          AND sub.enabled = 1
          AND s.status = 'ok'
          AND s.tg_peer_id IS NOT NULL
        ORDER BY (bind.backfill_state = 'running') DESC, bind.id
        LIMIT 1`,
    )
    .get() as { id: number } | undefined;
  return row?.id;
}

export function startBackfill(
  bindingId: number,
  minId: number,
  upperId: number,
  db: DB = getDb(),
): void {
  db.prepare(
    `UPDATE subscription_sources
        SET backfill_state = 'running', backfill_min_id = ?, backfill_upper_id = ?,
            backfill_loaded = 0, backfill_reached = NULL, backfill_error = NULL
      WHERE id = ?`,
  ).run(minId, upperId, bindingId);
}

export function advanceBackfill(
  bindingId: number,
  progress: { minId: number; loaded: number; reached: number | null },
  db: DB = getDb(),
): void {
  db.prepare(
    `UPDATE subscription_sources
        SET backfill_min_id = ?, backfill_loaded = backfill_loaded + ?,
            backfill_reached = COALESCE(?, backfill_reached)
      WHERE id = ?`,
  ).run(progress.minId, progress.loaded, progress.reached, bindingId);
}

export function finishBackfill(bindingId: number, db: DB = getDb()): void {
  db.prepare(
    "UPDATE subscription_sources SET backfill_state = 'done', backfill_error = NULL WHERE id = ?",
  ).run(bindingId);
}

export function failBackfill(bindingId: number, message: string, db: DB = getDb()): void {
  db.prepare(
    "UPDATE subscription_sources SET backfill_state = 'failed', backfill_error = ? WHERE id = ?",
  ).run(message, bindingId);
}

/** Backfill summary of a subscription, for the web app. */
export function backfillProgress(subscriptionId: number, db: DB = getDb()): BackfillProgress {
  const rows = db
    .prepare(
      `SELECT backfill_state AS state, COUNT(*) AS n
         FROM subscription_sources
        WHERE subscription_id = ? AND backfill_state != 'none'
        GROUP BY backfill_state`,
    )
    .all(subscriptionId) as Array<{ state: string; n: number }>;

  const by = (state: string) => rows.find((row) => row.state === state)?.n ?? 0;
  return {
    total: rows.reduce((sum, row) => sum + row.n, 0),
    done: by('done'),
    active: by('pending') + by('running'),
    failed: by('failed'),
  };
}
