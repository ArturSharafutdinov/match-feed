import { getDb, type DB } from './index.js';
import type { KeywordRow, SubscriptionRow } from './types.js';

/** Reading subscriptions and their keywords. */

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

export function listKeywords(subscriptionId: number, db: DB = getDb()): KeywordRow[] {
  return db
    .prepare('SELECT * FROM keywords WHERE subscription_id = ? ORDER BY created_at')
    .all(subscriptionId) as KeywordRow[];
}
