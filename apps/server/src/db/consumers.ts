import { createHash, randomBytes } from 'node:crypto';
import { getDb, type DB } from './index.js';
import { queueBackfill } from './repo.js';
import { nowSec, type ConsumerRow } from './types.js';

/**
 * Потребители данных: внешние сервисы, которые забирают посты подписки по HTTP.
 *
 * Токен привязан к одной подписке и в базе хранится только в виде SHA-256:
 * показать его можно один раз, при создании.
 */

/** Префикс помогает сканерам секретов находить токен, попавший в репозиторий. */
export const TOKEN_PREFIX = 'mf_';
/** Потребитель, не заходивший дольше этого срока, не держит чистку архива. */
export const ABANDONED_AFTER_DAYS = 30;

export function hashToken(token: string): string {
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

  // Первый потребитель обычно приходит к уже собранной подписке: источникам,
  // которые ещё не выгружались, ставим стартовую выгрузку.
  queueBackfill(subscriptionId, db);

  return { consumer: getConsumer(Number(info.lastInsertRowid), db) as ConsumerRow, token };
}

export function getConsumer(id: number, db: DB = getDb()): ConsumerRow | undefined {
  return db.prepare('SELECT * FROM consumers WHERE id = ?').get(id) as ConsumerRow | undefined;
}

export function findConsumerByToken(token: string, db: DB = getDb()): ConsumerRow | undefined {
  return db
    .prepare('SELECT * FROM consumers WHERE token_hash = ?')
    .get(hashToken(token)) as ConsumerRow | undefined;
}

/** Потребитель для интерфейса: без хэша токена, он клиенту ни к чему. */
export interface ConsumerSummary extends Omit<ConsumerRow, 'token_hash'> {
  /** Постов новее курсора, которые потребитель ещё не подтвердил. */
  lag: number;
  /** Не отозван и заходил недавно — именно такой держит чистку архива. */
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

export function isActive(consumer: ConsumerRow): boolean {
  if (consumer.revoked_at !== null) return false;
  const seen = consumer.last_seen_at ?? consumer.created_at;
  return seen >= nowSec() - ABANDONED_AFTER_DAYS * 24 * 3600;
}

/** Постов новее курсора. Дубли не считаются: потребителю их не отдают. */
export function lagOf(consumer: ConsumerRow, db: DB = getDb()): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM matches
        WHERE subscription_id = ? AND id > ? AND dup_of_match_id IS NULL`,
    )
    .get(consumer.subscription_id, consumer.cursor) as { n: number };
  return row.n;
}

/** Отметка «заходил»: пишем не чаще раза в полминуты, чтобы опрос не нагружал базу. */
export function touchConsumer(consumer: ConsumerRow, db: DB = getDb()): void {
  const now = nowSec();
  if (consumer.last_seen_at !== null && now - consumer.last_seen_at < 30) return;
  db.prepare('UPDATE consumers SET last_seen_at = ? WHERE id = ?').run(now, consumer.id);
}

/**
 * Курсор только растёт: меньшее значение — не ошибка, а запоздавший повтор, и
 * он ничего не откатывает. Возвращает курсор после подтверждения.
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

/** Наибольший id подписки, включая дубли: выше него подтверждать нечего. */
export function latestMatchId(subscriptionId: number, db: DB = getDb()): number {
  const row = db
    .prepare('SELECT MAX(id) AS id FROM matches WHERE subscription_id = ?')
    .get(subscriptionId) as { id: number | null };
  return row.id ?? 0;
}

/**
 * Самый маленький курсор среди активных потребителей подписки; null, если
 * активных нет. Всё, что не больше него, обработано всеми и может уйти в чистку.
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
