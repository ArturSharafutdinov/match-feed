import { getDb, type DB } from './index.js';
import { getSubscription } from './subscriptions.js';

/**
 * Ход стартовой выгрузки истории. Выгрузка идёт постранично и должна пережить
 * перезапуск, поэтому состояние живёт в связи подписки с источником, а не в
 * памяти: после рестарта чтение продолжается с последнего прочитанного id.
 */

/**
 * Ставит в очередь выгрузки связи, которые ещё не выгружались (или выгрузка
 * упала). Нужна, когда у подписки появился потребитель или выставили глубину
 * выгрузки уже после подключения источников. Уже выгруженные не трогает.
 */
export function queueBackfill(subscriptionId: number, db: DB = getDb()): number {
  const subscription = getSubscription(subscriptionId, db);
  if (!subscription || subscription.backfill_days <= 0) return 0;

  return db
    .prepare(
      `UPDATE subscription_sources
          SET backfill_state = 'pending', backfill_pending = 0, backfill_error = NULL,
              backfill_min_id = 0, backfill_upper_id = 0, backfill_loaded = 0,
              backfill_reached = NULL
        WHERE subscription_id = ? AND backfill_state IN ('none', 'failed')`,
    )
    .run(subscriptionId).changes;
}

/**
 * Связь, которой пора читать очередную страницу. Начатые идут первыми — так
 * источники догружаются по одному, а не все понемногу. Источник, который
 * ещё не резолвлен или закрыт, ждёт: читать его всё равно нечем.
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
