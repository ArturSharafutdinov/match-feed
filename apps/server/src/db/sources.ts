import { exportEnabled } from '../config.js';
import { getDb, type DB } from './index.js';
import { deleteSourceMatches } from './matches.js';
import { nowSec, type BoundSource, type SourceRow } from './types.js';

/** Sources and their links to subscriptions. */

const BOUND_SOURCE_COLUMNS = `
  s.*,
  bind.id AS binding_id,
  bind.subscription_id AS subscription_id,
  bind.source_id AS source_id,
  bind.enabled AS enabled,
  bind.use_own_keywords_only AS use_own_keywords_only,
  bind.catch_up_pending AS catch_up_pending,
  bind.backfill_state AS backfill_state,
  bind.backfill_min_id AS backfill_min_id,
  bind.backfill_upper_id AS backfill_upper_id,
  bind.backfill_loaded AS backfill_loaded,
  bind.backfill_reached AS backfill_reached,
  bind.backfill_error AS backfill_error`;

/** The sources of a subscription, with the settings of each link. */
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
 * Sources the user has added to at least one of their subscriptions.
 *
 * A source record is shared by all users, but the list is deliberately limited to
 * one’s own: otherwise it would show what others follow.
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

/** A user sees a source only if one of their subscriptions has it. */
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

export function createSource(input: string, username: string, db: DB = getDb()): number {
  const info = db
    .prepare('INSERT INTO sources (input, username, created_at) VALUES (?, ?, ?)')
    .run(input, username, nowSec());
  return Number(info.lastInsertRowid);
}

/** Puts the source at the head of the polling queue. */
export function requestCheck(sourceId: number, db: DB = getDb()): void {
  db.prepare('UPDATE sources SET next_check_at = 0 WHERE id = ?').run(sourceId);
}

export function findBinding(
  subscriptionId: number,
  sourceId: number,
  db: DB = getDb(),
): number | undefined {
  const row = db
    .prepare('SELECT id FROM subscription_sources WHERE subscription_id = ? AND source_id = ?')
    .get(subscriptionId, sourceId) as { id: number } | undefined;
  return row?.id;
}

export function updateBinding(
  bindingId: number,
  settings: { enabled?: boolean; use_own_keywords_only?: boolean },
  db: DB = getDb(),
): void {
  const set = (column: 'enabled' | 'use_own_keywords_only', value: boolean | undefined) => {
    if (value === undefined) return;
    db.prepare(`UPDATE subscription_sources SET ${column} = ? WHERE id = ?`).run(
      value ? 1 : 0,
      bindingId,
    );
  };
  db.transaction(() => {
    set('enabled', settings.enabled);
    set('use_own_keywords_only', settings.use_own_keywords_only);
  })();
}

/** The users whose subscriptions, own or shared with them, include the source. */
export function sourceAudience(sourceId: number, db: DB = getDb()): number[] {
  const rows = db
    .prepare(
      `SELECT sub.user_id AS id FROM subscription_sources bind
         JOIN subscriptions sub ON sub.id = bind.subscription_id
        WHERE bind.source_id = ?
        UNION
       SELECT member.user_id FROM subscription_sources bind
         JOIN subscription_members member ON member.subscription_id = bind.subscription_id
        WHERE bind.source_id = ?`,
    )
    .all(sourceId, sourceId) as { id: number }[];
  return rows.map((row) => row.id);
}

/** A source record lives while a subscription or a source set refers to it. */
export function deleteUnusedSources(db: DB = getDb()): void {
  db.prepare(
    `DELETE FROM sources
      WHERE NOT EXISTS (SELECT 1 FROM subscription_sources b WHERE b.source_id = sources.id)
        AND NOT EXISTS (SELECT 1 FROM source_set_items i WHERE i.source_id = sources.id)`,
  ).run();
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

/** Links of a source in every subscription where it is enabled and active. */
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

/** The existing source with the same public address, if there is one. */
export function findSourceByUsername(username: string, db: DB = getDb()): SourceRow | undefined {
  return db.prepare('SELECT * FROM sources WHERE username = ? COLLATE NOCASE').get(username) as
    SourceRow | undefined;
}

/**
 * SQL condition “links of this subscription load history”; the parameter is the
 * subscription id. Such a link gets a backfill of `backfill_days` instead of a
 * catch-up on the last 50 messages.
 */
export function historySql(): string {
  const enabled = Number(exportEnabled());
  return `(SELECT backfill_days FROM subscriptions WHERE id = ?) > 0 AND ${enabled} = 1`;
}

export function linkSource(
  subscriptionId: number,
  sourceId: number,
  options: { catchUp: boolean },
  db: DB = getDb(),
): number {
  const info = db
    .prepare(
      `INSERT INTO subscription_sources (subscription_id, source_id, catch_up_pending, backfill_state, created_at)
       VALUES (?, ?,
               CASE WHEN ${historySql()} THEN 0 ELSE ? END,
               CASE WHEN ${historySql()} THEN 'pending' ELSE 'none' END,
               ?)
       ON CONFLICT (subscription_id, source_id) DO NOTHING`,
    )
    .run(
      subscriptionId,
      sourceId,
      subscriptionId,
      options.catchUp ? 1 : 0,
      subscriptionId,
      nowSec(),
    );

  if (info.changes > 0) return Number(info.lastInsertRowid);

  return findBinding(subscriptionId, sourceId, db) as number;
}

/**
 * Removes a source from a subscription together with its matches and local
 * keywords. The source itself stays while another subscription or a source set
 * refers to it.
 */
export function unlinkSource(bindingId: number, db: DB = getDb()): void {
  const binding = db
    .prepare('SELECT subscription_id, source_id FROM subscription_sources WHERE id = ?')
    .get(bindingId) as { subscription_id: number; source_id: number } | undefined;
  if (!binding) return;

  const run = db.transaction(() => {
    deleteSourceMatches(binding.subscription_id, binding.source_id, db);
    db.prepare('DELETE FROM keywords WHERE subscription_id = ? AND source_id = ?').run(
      binding.subscription_id,
      binding.source_id,
    );
    db.prepare('DELETE FROM subscription_sources WHERE id = ?').run(bindingId);
    deleteUnusedSources(db);
  });

  run();
}

export function clearCatchUp(bindingId: number, db: DB = getDb()): void {
  db.prepare('UPDATE subscription_sources SET catch_up_pending = 0 WHERE id = ?').run(bindingId);
}
