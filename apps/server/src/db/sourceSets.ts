import { getDb } from './index.js';
import { DEEP_BACKFILL_SQL } from './sources.js';
import { nowSec } from './types.js';
import type { SourceRow } from './types.js';

/**
 * Наборы источников: именованный список каналов, который подключается к
 * подписке живой связью.
 *
 * Живая — значит источник, добавленный в набор позже, сам появляется во всех
 * подписках, где набор используется. Ради этого наборы и существуют: иначе
 * новую барахолку пришлось бы вручную добавлять в каждую подписку.
 */

export interface SourceSetRow {
  id: number;
  user_id: number;
  name: string;
  /** Опубликован: виден всем участникам и доступен им для подключения. */
  is_shared: number;
  created_at: number;
}

export interface SourceSetView extends SourceSetRow {
  source_count: number;
  /** Сколько подписок **этого** пользователя используют набор. */
  subscription_count: number;
  is_own: number;
  owner_name: string | null;
  /** Для своего опубликованного набора — сколько чужих подписок его подключили. */
  used_by_others: number;
}

/**
 * Свои наборы и опубликованные чужие. Свои идут первыми.
 *
 * `subscription_count` намеренно считает только подписки самого пользователя:
 * это число, на которое он может повлиять. Чужое использование видно отдельно,
 * в `used_by_others`, и только автору — оно нужно для предупреждения при снятии
 * публикации.
 */
export function listSourceSets(userId: number): SourceSetView[] {
  return getDb()
    .prepare(
      `SELECT s.*,
              (SELECT COUNT(*) FROM source_set_items i WHERE i.source_set_id = s.id)
                AS source_count,
              (SELECT COUNT(*) FROM subscription_source_sets ss
                 JOIN subscriptions sub ON sub.id = ss.subscription_id
                WHERE ss.source_set_id = s.id AND sub.user_id = ?)
                AS subscription_count,
              (SELECT COUNT(*) FROM subscription_source_sets ss
                 JOIN subscriptions sub ON sub.id = ss.subscription_id
                WHERE ss.source_set_id = s.id AND sub.user_id <> s.user_id)
                AS used_by_others,
              (s.user_id = ?) AS is_own,
              u.display_name AS owner_name
         FROM source_sets s
         JOIN users u ON u.id = s.user_id
        WHERE s.user_id = ? OR s.is_shared = 1
        ORDER BY (s.user_id = ?) DESC, s.created_at`,
    )
    .all(userId, userId, userId, userId) as SourceSetView[];
}

export function getOwnedSourceSet(id: number, userId: number): SourceSetRow | undefined {
  return getDb()
    .prepare('SELECT * FROM source_sets WHERE id = ? AND user_id = ?')
    .get(id, userId) as SourceSetRow | undefined;
}

/** Набор, который пользователь вправе читать и подключать: свой либо общий. */
export function getUsableSourceSet(id: number, userId: number): SourceSetRow | undefined {
  return getDb()
    .prepare('SELECT * FROM source_sets WHERE id = ? AND (user_id = ? OR is_shared = 1)')
    .get(id, userId) as SourceSetRow | undefined;
}

/**
 * Набор, состав которого пользователь вправе видеть: свой, общий, а также любой,
 * подключённый к подписке, где он участник. Последнее нужно, чтобы участник
 * видел, откуда взялись источники чужой подписки, даже если сам набор не
 * опубликован. Подключать такой набор к своим подпискам это не позволяет.
 */
export function getReadableSourceSet(id: number, userId: number): SourceSetRow | undefined {
  return getDb()
    .prepare(
      `SELECT s.* FROM source_sets s
        WHERE s.id = ?
          AND (s.user_id = ?
               OR s.is_shared = 1
               OR EXISTS (
                    SELECT 1 FROM subscription_source_sets ss
                      JOIN subscription_members sm ON sm.subscription_id = ss.subscription_id
                     WHERE ss.source_set_id = s.id AND sm.user_id = ?))`,
    )
    .get(id, userId, userId) as SourceSetRow | undefined;
}

/**
 * Публикация и снятие публикации.
 *
 * Снятие не отнимает у других уже подключённые источники: связь с набором
 * разрывается, а источники остаются в их подписках как добавленные вручную —
 * ровно так же, как при удалении набора. Молча прекращать чужое слежение
 * нельзя, а живые обновления после снятия публикации приходить не должны.
 */
export function setSourceSetShared(id: number, shared: boolean): void {
  const db = getDb();

  const run = db.transaction(() => {
    db.prepare('UPDATE source_sets SET is_shared = ? WHERE id = ?').run(shared ? 1 : 0, id);
    if (shared) return;

    const foreign = db
      .prepare(
        `SELECT ss.subscription_id AS id FROM subscription_source_sets ss
           JOIN subscriptions sub ON sub.id = ss.subscription_id
           JOIN source_sets s ON s.id = ss.source_set_id
          WHERE ss.source_set_id = ? AND sub.user_id <> s.user_id`,
      )
      .all(id) as { id: number }[];

    for (const subscription of foreign) {
      db.prepare(
        `UPDATE subscription_sources SET from_source_set_id = NULL
          WHERE subscription_id = ? AND from_source_set_id = ?`,
      ).run(subscription.id, id);
      db.prepare(
        'DELETE FROM subscription_source_sets WHERE subscription_id = ? AND source_set_id = ?',
      ).run(subscription.id, id);
    }
  });

  run();
}

export function createSourceSet(userId: number, name: string): SourceSetRow {
  const info = getDb()
    .prepare('INSERT INTO source_sets (user_id, name, created_at) VALUES (?, ?, ?)')
    .run(userId, name, nowSec());
  return getDb()
    .prepare('SELECT * FROM source_sets WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as SourceSetRow;
}

export function renameSourceSet(id: number, name: string): void {
  getDb().prepare('UPDATE source_sets SET name = ? WHERE id = ?').run(name, id);
}

export function deleteSourceSet(id: number): void {
  // Связи с подписками уходят каскадом; сами источники остаются на месте,
  // включая те, что попали в подписки из этого набора.
  getDb().prepare('DELETE FROM source_sets WHERE id = ?').run(id);
}

export function sourcesInSet(sourceSetId: number): SourceRow[] {
  return getDb()
    .prepare(
      `SELECT s.* FROM source_set_items i
         JOIN sources s ON s.id = i.source_id
        WHERE i.source_set_id = ?
        ORDER BY i.created_at`,
    )
    .all(sourceSetId) as SourceRow[];
}

export function addSourceToSet(sourceSetId: number, sourceId: number): void {
  getDb()
    .prepare(
      `INSERT INTO source_set_items (source_set_id, source_id, created_at) VALUES (?, ?, ?)
       ON CONFLICT (source_set_id, source_id) DO NOTHING`,
    )
    .run(sourceSetId, sourceId, nowSec());
  syncSet(sourceSetId);
}

export function removeSourceFromSet(sourceSetId: number, sourceId: number): void {
  getDb()
    .prepare('DELETE FROM source_set_items WHERE source_set_id = ? AND source_id = ?')
    .run(sourceSetId, sourceId);
  syncSet(sourceSetId);
}

export function listSetsOfSubscription(subscriptionId: number): SourceSetRow[] {
  return getDb()
    .prepare(
      `SELECT s.* FROM subscription_source_sets ss
         JOIN source_sets s ON s.id = ss.source_set_id
        WHERE ss.subscription_id = ?
        ORDER BY ss.created_at`,
    )
    .all(subscriptionId) as SourceSetRow[];
}

export function attachSet(subscriptionId: number, sourceSetId: number): void {
  getDb()
    .prepare(
      `INSERT INTO subscription_source_sets (subscription_id, source_set_id, created_at)
       VALUES (?, ?, ?) ON CONFLICT (subscription_id, source_set_id) DO NOTHING`,
    )
    .run(subscriptionId, sourceSetId, nowSec());
  syncSubscription(subscriptionId);
}

export function detachSet(subscriptionId: number, sourceSetId: number): void {
  const db = getDb();
  db.prepare(
    'DELETE FROM subscription_source_sets WHERE subscription_id = ? AND source_set_id = ?',
  ).run(subscriptionId, sourceSetId);
  syncSubscription(subscriptionId);
}

/**
 * Приводит связи подписки в соответствие с подключёнными наборами.
 *
 * Добавляет недостающие источники и убирает те, что пришли из набора и больше
 * в нём не состоят. Источники, добавленные в подписку вручную, не трогаются:
 * у них `from_source_set_id` пуст.
 */
function syncSubscription(subscriptionId: number): void {
  const db = getDb();

  const run = db.transaction(() => {
    // Что должно быть: объединение источников всех подключённых наборов.
    const expected = db
      .prepare(
        `SELECT DISTINCT i.source_id AS source_id, MIN(i.source_set_id) AS set_id
           FROM subscription_source_sets ss
           JOIN source_set_items i ON i.source_set_id = ss.source_set_id
          WHERE ss.subscription_id = ?
          GROUP BY i.source_id`,
      )
      .all(subscriptionId) as { source_id: number; set_id: number }[];

    const expectedIds = new Set(expected.map((row) => row.source_id));

    for (const row of expected) {
      // DO NOTHING, а не DO UPDATE: пометку «пришёл из набора» получает только
      // связь, которую мы сейчас создали. Присваивать набору уже существующую
      // связь нельзя — она могла быть добавлена вручную, и тогда отключение
      // набора унесло бы её вместе с совпадениями и словами.
      db.prepare(
        `INSERT INTO subscription_sources (subscription_id, source_id, from_source_set_id,
                                    backfill_pending, backfill_state, created_at)
         VALUES (?, ?, ?,
                 CASE WHEN ${DEEP_BACKFILL_SQL} THEN 0 ELSE 1 END,
                 CASE WHEN ${DEEP_BACKFILL_SQL} THEN 'pending' ELSE 'none' END,
                 ?)
         ON CONFLICT (subscription_id, source_id) DO NOTHING`,
      ).run(subscriptionId, row.source_id, row.set_id, subscriptionId, subscriptionId, nowSec());
    }

    // Пришедшие из набора и выбывшие из него — убираем вместе с их
    // совпадениями и локальными словами, как при обычной отвязке.
    const orphans = db
      .prepare(
        `SELECT source_id FROM subscription_sources
          WHERE subscription_id = ? AND from_source_set_id IS NOT NULL`,
      )
      .all(subscriptionId) as { source_id: number }[];

    for (const orphan of orphans) {
      if (expectedIds.has(orphan.source_id)) continue;
      db.prepare('DELETE FROM matches WHERE subscription_id = ? AND source_id = ?').run(
        subscriptionId,
        orphan.source_id,
      );
      db.prepare('DELETE FROM keywords WHERE subscription_id = ? AND source_id = ?').run(
        subscriptionId,
        orphan.source_id,
      );
      db.prepare(
        'DELETE FROM subscription_sources WHERE subscription_id = ? AND source_id = ?',
      ).run(subscriptionId, orphan.source_id);
    }
  });

  run();
}

/** Пересобирает все подписки, где используется этот набор. */
function syncSet(sourceSetId: number): void {
  const subscriptions = getDb()
    .prepare('SELECT subscription_id AS id FROM subscription_source_sets WHERE source_set_id = ?')
    .all(sourceSetId) as { id: number }[];

  for (const subscription of subscriptions) syncSubscription(subscription.id);
}
