import { getDb, type DB } from './index.js';
import { nowSec, type MatchOrigin, type MatchRow } from './types.js';

/** Запись находок и поиск одной из них; выборки для ленты — в matchesQuery.ts. */

export interface MatchInsert {
  subscriptionId: number;
  sourceId: number;
  tgMessageId: number;
  text: string;
  textHash: string;
  messageDate: number;
  link: string;
  matchedTerms: string[];
  senderTitle: string | null;
  hasMedia: boolean;
  dupOfMatchId: number | null;
  /** По умолчанию — обычный опрос. */
  origin?: MatchOrigin;
  /** Пост из стартовой выгрузки не считается новым: в ленте он сразу прочитан. */
  isRead?: boolean;
}

/** Возвращает id вставленной записи или null, если сообщение уже записано в этой группе. */
export function insertMatch(input: MatchInsert, db: DB = getDb()): number | null {
  const result = db
    .prepare(
      `INSERT INTO matches
         (subscription_id, source_id, tg_message_id, text, text_hash, message_date, link,
          matched_terms, sender_title, has_media, dup_of_match_id, origin, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (subscription_id, source_id, tg_message_id) DO NOTHING`,
    )
    .run(
      input.subscriptionId,
      input.sourceId,
      input.tgMessageId,
      input.text,
      input.textHash,
      input.messageDate,
      input.link,
      JSON.stringify(input.matchedTerms),
      input.senderTitle,
      input.hasMedia ? 1 : 0,
      input.dupOfMatchId,
      input.origin ?? 'live',
      input.isRead ? 1 : 0,
      nowSec(),
    );

  return result.changes > 0 ? Number(result.lastInsertRowid) : null;
}

/**
 * Ищет оригинал того же поста в этой группе поиска внутри окна схлопывания.
 * Так одна новость из десяти каналов даёт одну карточку, а не десять.
 *
 * Окно обычно считается от момента записи. У постов стартовой выгрузки все
 * записи создаются сейчас, поэтому для них передаётся `referenceDate` — дата
 * публикации, и окно считается по датам сообщений: иначе повтор недельной
 * давности счёлся бы дублем.
 */
export function findCrossPostOriginal(
  subscriptionId: number,
  textHash: string,
  windowHours: number,
  referenceDate: number | null = null,
  db: DB = getDb(),
): MatchRow | undefined {
  if (windowHours <= 0) return undefined;

  if (referenceDate !== null) {
    const span = windowHours * 3600;
    return db
      .prepare(
        `SELECT * FROM matches
          WHERE subscription_id = ?
            AND text_hash = ?
            AND dup_of_match_id IS NULL
            AND message_date BETWEEN ? AND ?
          ORDER BY message_date
          LIMIT 1`,
      )
      .get(subscriptionId, textHash, referenceDate - span, referenceDate + span) as
      MatchRow | undefined;
  }

  return db
    .prepare(
      `SELECT * FROM matches
        WHERE subscription_id = ?
          AND text_hash = ?
          AND dup_of_match_id IS NULL
          AND created_at >= ?
        ORDER BY created_at
        LIMIT 1`,
    )
    .get(subscriptionId, textHash, nowSec() - windowHours * 3600) as MatchRow | undefined;
}

export function getMatch(id: number, db: DB = getDb()): MatchRow | undefined {
  return db.prepare('SELECT * FROM matches WHERE id = ?').get(id) as MatchRow | undefined;
}
