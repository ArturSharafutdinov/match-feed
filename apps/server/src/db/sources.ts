import { getDb, type DB } from './index.js';
import { nowSec, type BoundSource, type SourceRow } from './types.js';

/** Источники и их привязки к подпискам. */

const BOUND_SOURCE_COLUMNS = `
  s.*,
  bind.id AS binding_id,
  bind.subscription_id AS subscription_id,
  bind.source_id AS source_id,
  bind.enabled AS enabled,
  bind.use_own_keywords_only AS use_own_keywords_only,
  bind.backfill_pending AS backfill_pending,
  bind.backfill_state AS backfill_state,
  bind.backfill_min_id AS backfill_min_id,
  bind.backfill_upper_id AS backfill_upper_id,
  bind.backfill_loaded AS backfill_loaded,
  bind.backfill_reached AS backfill_reached,
  bind.backfill_error AS backfill_error`;

/** Источники, привязанные к группе поиска, вместе с настройками привязки. */
export function listSources(subscriptionId: number, db: DB = getDb()): BoundSource[] {
  return db
    .prepare(
      `SELECT ${BOUND_SOURCE_COLUMNS}
         FROM subscription_sources bind
         JOIN sources s ON s.id = bind.source_id
        WHERE bind.subscription_id = ?
        ORDER BY bind.created_at`,
    )
    .all(subscriptionId) as BoundSource[];
}

/**
 * Источники, которые пользователь уже добавлял хотя бы в одну свою группу.
 *
 * Запись источника общая для всех пользователей, но список намеренно
 * ограничен своими: иначе он показывал бы, за чем следят другие.
 */
export function listUserSources(
  userId: number,
  db: DB = getDb(),
): (SourceRow & { subscription_names: string })[] {
  return db
    .prepare(
      `SELECT s.*,
              COALESCE(GROUP_CONCAT(sub.name, ', '), '') AS subscription_names
         FROM sources s
         JOIN subscription_sources bind ON bind.source_id = s.id
         JOIN subscriptions sub ON sub.id = bind.subscription_id
        WHERE sub.user_id = ?
        GROUP BY s.id
        ORDER BY s.created_at`,
    )
    .all(userId) as (SourceRow & { subscription_names: string })[];
}

/** Источник виден пользователю, только если он есть хотя бы в одной его группе. */
export function userCanUseSource(userId: number, sourceId: number, db: DB = getDb()): boolean {
  const row = db
    .prepare(
      `SELECT 1 AS ok FROM subscription_sources bind
         JOIN subscriptions sub ON sub.id = bind.subscription_id
        WHERE bind.source_id = ? AND sub.user_id = ?
        LIMIT 1`,
    )
    .get(sourceId, userId);
  return Boolean(row);
}

export function getSource(id: number, db: DB = getDb()): SourceRow | undefined {
  return db.prepare('SELECT * FROM sources WHERE id = ?').get(id) as SourceRow | undefined;
}

export function getBoundSource(bindingId: number, db: DB = getDb()): BoundSource | undefined {
  return db
    .prepare(
      `SELECT ${BOUND_SOURCE_COLUMNS}
         FROM subscription_sources bind
         JOIN sources s ON s.id = bind.source_id
        WHERE bind.id = ?`,
    )
    .get(bindingId) as BoundSource | undefined;
}

/** Привязки источника ко всем группам поиска, где он включён и группа активна. */
export function activeBindings(sourceId: number, db: DB = getDb()): BoundSource[] {
  return db
    .prepare(
      `SELECT ${BOUND_SOURCE_COLUMNS}
         FROM subscription_sources bind
         JOIN sources s ON s.id = bind.source_id
         JOIN subscriptions sub ON sub.id = bind.subscription_id
        WHERE bind.source_id = ? AND bind.enabled = 1 AND sub.enabled = 1`,
    )
    .all(sourceId) as BoundSource[];
}

/** Существующий источник с таким же публичным адресом, если он уже заведён. */
export function findSourceByUsername(username: string, db: DB = getDb()): SourceRow | undefined {
  return db.prepare('SELECT * FROM sources WHERE username = ? COLLATE NOCASE').get(username) as
    SourceRow | undefined;
}

/**
 * SQL-условие «у подписки включена стартовая выгрузка истории»; параметр — id
 * подписки. Связь с такой подпиской вместо разовой догонки последних 50
 * сообщений получает полноценную выгрузку за `backfill_days`.
 */
export const DEEP_BACKFILL_SQL = '(SELECT backfill_days FROM subscriptions WHERE id = ?) > 0';

export function linkSource(
  subscriptionId: number,
  sourceId: number,
  options: { backfill: boolean },
  db: DB = getDb(),
): number {
  const info = db
    .prepare(
      `INSERT INTO subscription_sources (subscription_id, source_id, backfill_pending, backfill_state, created_at)
       VALUES (?, ?,
               CASE WHEN ${DEEP_BACKFILL_SQL} THEN 0 ELSE ? END,
               CASE WHEN ${DEEP_BACKFILL_SQL} THEN 'pending' ELSE 'none' END,
               ?)
       ON CONFLICT (subscription_id, source_id) DO NOTHING`,
    )
    .run(
      subscriptionId,
      sourceId,
      subscriptionId,
      options.backfill ? 1 : 0,
      subscriptionId,
      nowSec(),
    );

  if (info.changes > 0) return Number(info.lastInsertRowid);

  const existing = db
    .prepare('SELECT id FROM subscription_sources WHERE subscription_id = ? AND source_id = ?')
    .get(subscriptionId, sourceId) as { id: number };
  return existing.id;
}

/**
 * Отвязывает источник от группы поиска вместе с её совпадениями и локальными
 * словами. Сам источник удаляется, только если его больше никто не использует —
 * иначе отвязка от одной группы сломала бы остальные.
 */
export function unlinkSource(bindingId: number, db: DB = getDb()): void {
  const binding = db
    .prepare('SELECT subscription_id, source_id FROM subscription_sources WHERE id = ?')
    .get(bindingId) as { subscription_id: number; source_id: number } | undefined;
  if (!binding) return;

  const run = db.transaction(() => {
    db.prepare('DELETE FROM matches WHERE subscription_id = ? AND source_id = ?').run(
      binding.subscription_id,
      binding.source_id,
    );
    db.prepare('DELETE FROM keywords WHERE subscription_id = ? AND source_id = ?').run(
      binding.subscription_id,
      binding.source_id,
    );
    db.prepare('DELETE FROM subscription_sources WHERE id = ?').run(bindingId);

    const remaining = db
      .prepare('SELECT COUNT(*) AS n FROM subscription_sources WHERE source_id = ?')
      .get(binding.source_id) as { n: number };
    if (remaining.n === 0) {
      db.prepare('DELETE FROM sources WHERE id = ?').run(binding.source_id);
    }
  });

  run();
}

export function clearBackfill(bindingId: number, db: DB = getDb()): void {
  db.prepare('UPDATE subscription_sources SET backfill_pending = 0 WHERE id = ?').run(bindingId);
}
