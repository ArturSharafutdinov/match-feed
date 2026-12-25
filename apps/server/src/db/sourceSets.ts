import { getDb } from './index.js';
import { deleteSourceMatches } from './matches.js';
import { DEEP_BACKFILL_SQL, deleteUnusedSources } from './sources.js';
import { nowSec } from './types.js';
import type { SourceRow } from './types.js';

/**
 * Source sets: a named list of channels attached to subscriptions by a live link.
 *
 * Live means that a source added to a set later appears by itself in every
 * subscription using the set. That is the point of sets: otherwise a new channel
 * would have to be added to each subscription by hand.
 */

export interface SourceSetRow {
  id: number;
  user_id: number;
  name: string;
  /** Published: every user can see it and attach it. */
  is_shared: number;
  created_at: number;
}

export interface SourceSetView extends SourceSetRow {
  source_count: number;
  /** How many subscriptions of **this** user use the set. */
  subscription_count: number;
  is_own: number;
  owner_name: string | null;
  /** For one’s own published set: how many of other people’s subscriptions use it. */
  used_by_others: number;
}

/**
 * The user’s own sets and other people’s published ones, own first.
 *
 * `subscription_count` deliberately counts only the user’s own subscriptions:
 * that is the number they can change. Use by others is reported separately, in
 * `used_by_others`, to the author only, for the warning shown when unpublishing.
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

/** A set the user may read and attach: their own or a shared one. */
export function getUsableSourceSet(id: number, userId: number): SourceSetRow | undefined {
  return getDb()
    .prepare('SELECT * FROM source_sets WHERE id = ? AND (user_id = ? OR is_shared = 1)')
    .get(id, userId) as SourceSetRow | undefined;
}

/**
 * A set whose sources the user may see: their own, a shared one, or one attached
 * to a subscription they are a member of. The last lets a member see where the
 * sources of someone else’s subscription came from even if the set is not
 * published. It does not allow attaching the set to their own subscriptions.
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
 * Publishing and unpublishing.
 *
 * Unpublishing takes no sources away from others: the link to the set is cut and
 * the sources stay in their subscriptions as if added by hand, just as when a
 * set is deleted. What someone follows must not stop silently, and live updates
 * must not keep arriving after the set is unpublished.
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
  // Links to subscriptions go by cascade; the sources themselves stay, including
  // those that reached subscriptions through this set.
  getDb().prepare('DELETE FROM source_sets WHERE id = ?').run(id);
  deleteUnusedSources();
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
  deleteUnusedSources();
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
 * Brings a subscription’s sources in line with the sets attached to it.
 *
 * Adds the missing ones and removes those that came from a set and are no longer
 * in it. Sources added by hand are not touched: their `from_source_set_id` is
 * empty.
 */
function syncSubscription(subscriptionId: number): void {
  const db = getDb();

  const run = db.transaction(() => {
    // What should be there: the union of the sources of all attached sets.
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
      // DO NOTHING, not DO UPDATE: only a link created right now is marked as
      // coming from a set. An existing link must not be handed to the set: it may
      // have been added by hand, and detaching the set would then take it away
      // together with its matches and keywords.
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

    // Sources that came from a set and dropped out of it are removed with their
    // matches and local keywords, as in an ordinary removal.
    const orphans = db
      .prepare(
        `SELECT source_id FROM subscription_sources
          WHERE subscription_id = ? AND from_source_set_id IS NOT NULL`,
      )
      .all(subscriptionId) as { source_id: number }[];

    for (const orphan of orphans) {
      if (expectedIds.has(orphan.source_id)) continue;
      deleteSourceMatches(subscriptionId, orphan.source_id, db);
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

/** Rebuilds every subscription that uses this set. */
function syncSet(sourceSetId: number): void {
  const subscriptions = getDb()
    .prepare('SELECT subscription_id AS id FROM subscription_source_sets WHERE source_set_id = ?')
    .all(sourceSetId) as { id: number }[];

  for (const subscription of subscriptions) syncSubscription(subscription.id);
}
