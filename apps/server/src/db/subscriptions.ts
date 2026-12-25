import { getDb, type DB } from './index.js';
import { nowSec, type SubscriptionRow } from './types.js';

/** Reading and writing subscriptions. */

/** Every subscription of every user, for the poller and maintenance only. */
export function listAllSubscriptions(db: DB = getDb()): SubscriptionRow[] {
  return db.prepare('SELECT * FROM subscriptions ORDER BY created_at').all() as SubscriptionRow[];
}

export function listSubscriptions(userId: number, db: DB = getDb()): SubscriptionRow[] {
  return db
    .prepare('SELECT * FROM subscriptions WHERE user_id = ? ORDER BY created_at')
    .all(userId) as SubscriptionRow[];
}

export function getSubscription(id: number, db: DB = getDb()): SubscriptionRow | undefined {
  return db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(id) as
    SubscriptionRow | undefined;
}

export function createSubscription(
  userId: number,
  name: string,
  db: DB = getDb(),
): SubscriptionRow {
  const info = db
    .prepare('INSERT INTO subscriptions (user_id, name, created_at) VALUES (?, ?, ?)')
    .run(userId, name, nowSec());
  return getSubscription(Number(info.lastInsertRowid), db) as SubscriptionRow;
}

/** Writes the given columns. Their names must come from code, never from a request. */
export function updateSubscription(
  id: number,
  columns: Record<string, unknown>,
  db: DB = getDb(),
): void {
  const names = Object.keys(columns);
  if (names.length === 0) return;
  db.prepare(
    `UPDATE subscriptions SET ${names.map((name) => `${name} = ?`).join(', ')} WHERE id = ?`,
  ).run(...Object.values(columns), id);
}

export function deleteSubscription(id: number, userId: number, db: DB = getDb()): void {
  db.prepare('DELETE FROM subscriptions WHERE id = ? AND user_id = ?').run(id, userId);
}
