import { createHash, randomBytes } from 'node:crypto';
import { getDb, type DB } from './index.js';
import { queueBackfill } from './backfill.js';
import { nowSec, type ConsumerRow, type MatchRow } from './types.js';

/**
 * Data consumers: external services that fetch a subscription’s posts over HTTP.
 *
 * A token is bound to one subscription and stored only as SHA-256: it can be
 * shown once, when it is created.
 */

/** A prefix helps secret scanners spot a token that ended up in a repository. */
const TOKEN_PREFIX = 'mf_';
/** A consumer silent for longer than this no longer holds back retention. */
export const ABANDONED_AFTER_DAYS = 30;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createConsumer(
  subscriptionId: number,
  name: string,
  db: DB = getDb(),
): { consumer: ConsumerRow; token: string } {
  const token = TOKEN_PREFIX + randomBytes(32).toString('base64url');

  const info = db
    .prepare(
      'INSERT INTO consumers (subscription_id, name, token_hash, created_at) VALUES (?, ?, ?, ?)',
    )
    .run(subscriptionId, name, hashToken(token), nowSec());

  // The first consumer usually arrives at a subscription already set up: queue a
  // backfill for the sources that have not had one.
  queueBackfill(subscriptionId, db);

  return { consumer: getConsumer(Number(info.lastInsertRowid), db) as ConsumerRow, token };
}

export function getConsumer(id: number, db: DB = getDb()): ConsumerRow | undefined {
  return db.prepare('SELECT * FROM consumers WHERE id = ?').get(id) as ConsumerRow | undefined;
}

export function findConsumerByToken(token: string, db: DB = getDb()): ConsumerRow | undefined {
  return db.prepare('SELECT * FROM consumers WHERE token_hash = ?').get(hashToken(token)) as
    ConsumerRow | undefined;
}

/** A consumer for the web app: without the token hash, which the client has no use for. */
export interface ConsumerSummary extends Omit<ConsumerRow, 'token_hash'> {
  /** Posts newer than the cursor that the consumer has not acknowledged yet. */
  lag: number;
  /** Not revoked and seen recently: such a consumer holds back retention. */
  active: boolean;
}

export function summarize(consumer: ConsumerRow, db: DB = getDb()): ConsumerSummary {
  const { token_hash: _hash, ...rest } = consumer;
  return { ...rest, lag: lagOf(consumer, db), active: isActive(consumer) };
}

export function listConsumers(subscriptionId: number, db: DB = getDb()): ConsumerSummary[] {
  const rows = db
    .prepare('SELECT * FROM consumers WHERE subscription_id = ? ORDER BY created_at DESC, id DESC')
    .all(subscriptionId) as ConsumerRow[];

  return rows.map((row) => summarize(row, db));
}

function isActive(consumer: ConsumerRow): boolean {
  if (consumer.revoked_at !== null) return false;
  const seen = consumer.last_seen_at ?? consumer.created_at;
  return seen >= nowSec() - ABANDONED_AFTER_DAYS * 24 * 3600;
}

/** Posts newer than the cursor. Duplicates are not counted: they are not delivered. */
export function lagOf(consumer: ConsumerRow, db: DB = getDb()): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM matches
        WHERE subscription_id = ? AND id > ? AND dup_of_match_id IS NULL`,
    )
    .get(consumer.subscription_id, consumer.cursor) as { n: number };
  return row.n;
}

/** “Last seen”, written at most twice a minute so that polling does not load the database. */
export function touchConsumer(consumer: ConsumerRow, db: DB = getDb()): void {
  const now = nowSec();
  if (consumer.last_seen_at !== null && now - consumer.last_seen_at < 30) return;
  db.prepare('UPDATE consumers SET last_seen_at = ? WHERE id = ?').run(now, consumer.id);
}

/**
 * The cursor only grows: a smaller value is a late retry, not an error, and rolls
 * nothing back. Returns the cursor after the acknowledgement.
 */
export function advanceCursor(consumerId: number, cursor: number, db: DB = getDb()): number {
  db.prepare('UPDATE consumers SET cursor = MAX(cursor, ?) WHERE id = ?').run(cursor, consumerId);
  return (getConsumer(consumerId, db) as ConsumerRow).cursor;
}

export function revokeConsumer(id: number, db: DB = getDb()): void {
  db.prepare('UPDATE consumers SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(
    nowSec(),
    id,
  );
}

export function deleteConsumer(id: number, db: DB = getDb()): void {
  db.prepare('DELETE FROM consumers WHERE id = ?').run(id);
}

/** Highest id of the subscription, duplicates included: nothing above it can be acknowledged. */
export function latestMatchId(subscriptionId: number, db: DB = getDb()): number {
  const row = db
    .prepare('SELECT MAX(id) AS id FROM matches WHERE subscription_id = ?')
    .get(subscriptionId) as { id: number | null };
  return row.id ?? 0;
}

/**
 * The lowest cursor among the active consumers of a subscription, or null if
 * there are none. Everything up to it has been processed by all and may be purged.
 */
export function slowestActiveCursor(subscriptionId: number, db: DB = getDb()): number | null {
  const threshold = nowSec() - ABANDONED_AFTER_DAYS * 24 * 3600;
  const row = db
    .prepare(
      `SELECT MIN(cursor) AS cursor FROM consumers
        WHERE subscription_id = ? AND revoked_at IS NULL
          AND COALESCE(last_seen_at, created_at) >= ?`,
    )
    .get(subscriptionId, threshold) as { cursor: number | null };
  return row.cursor;
}

export function hasLiveConsumer(subscriptionId: number, db: DB = getDb()): boolean {
  return (
    db
      .prepare('SELECT 1 FROM consumers WHERE subscription_id = ? AND revoked_at IS NULL LIMIT 1')
      .get(subscriptionId) !== undefined
  );
}

export interface JournalRow extends MatchRow {
  source_username: string | null;
  source_title: string | null;
  source_kind: string | null;
}

/** Posts of a subscription after the given id, oldest first, without cross-posts. */
export function journalRows(
  subscriptionId: number,
  after: number,
  limit: number,
  db: DB = getDb(),
): JournalRow[] {
  return db
    .prepare(
      `SELECT m.*, s.username AS source_username, s.title AS source_title, s.kind AS source_kind
         FROM matches m
         JOIN sources s ON s.id = m.source_id
        WHERE m.subscription_id = ? AND m.id > ? AND m.dup_of_match_id IS NULL
        ORDER BY m.id
        LIMIT ?`,
    )
    .all(subscriptionId, after, limit) as JournalRow[];
}

export interface JournalSource {
  id: number;
  username: string | null;
  title: string | null;
  status: string;
  last_checked_at: number | null;
  backfill_state: string;
  backfill_loaded: number;
  backfill_reached: number | null;
  backfill_error: string | null;
}

/** The sources a consumer reads from: those switched on in the subscription. */
export function journalSources(subscriptionId: number, db: DB = getDb()): JournalSource[] {
  return db
    .prepare(
      `SELECT s.id, s.username, s.title, s.status, s.last_checked_at,
              bind.backfill_state, bind.backfill_loaded, bind.backfill_reached, bind.backfill_error
         FROM subscription_sources bind
         JOIN sources s ON s.id = bind.source_id
        WHERE bind.subscription_id = ? AND bind.enabled = 1
        ORDER BY bind.id`,
    )
    .all(subscriptionId) as JournalSource[];
}
