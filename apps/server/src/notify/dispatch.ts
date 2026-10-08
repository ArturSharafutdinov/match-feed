import { getDb } from '../db/index.js';
import { nowSec, type MatchRow, type SubscriptionRow } from '../db/types.js';
import { publish, publishMatch } from './feed.js';
import { isQuietNow, parseQuietHours } from './quietHours.js';

/**
 * Решает, показывать ли уведомление по свежему совпадению.
 *
 * Карточка в ленте появляется всегда — это просто данные. Уведомление же
 * зависит от режима группы поиска: `instant` показывает сразу, `digest`
 * копит до следующей сводки, `silent` не уведомляет никогда.
 */

/** Порог, после которого группа поиска сама переезжает на дайджест. */
export const THROTTLE_PER_HOUR = 50;

export function dispatchMatch(group: SubscriptionRow, match: MatchRow): void {
  const owner = group.user_id;

  const effective = applyThrottle(group);

  if (effective.delivery_mode === 'silent') {
    markNotified([match.id]);
    publishMatch(match, false, owner);
    return;
  }

  if (effective.delivery_mode === 'digest') {
    publishMatch(match, false, owner);
    return;
  }

  if (isQuietNow(parseQuietHours(effective.quiet_hours))) {
    // Копим до конца тихих часов: сводка заберёт накопленное первым же тиком.
    publishMatch(match, false, owner);
    return;
  }

  markNotified([match.id]);
  publishMatch(match, true, owner);
}

/**
 * Предохранитель от слишком широких ключевых слов: если группа выдаёт больше
 * THROTTLE_PER_HOUR совпадений в час, переводим её на дайджест и говорим об этом
 * в интерфейсе. Иначе десяток новостных каналов превращает приложение в мусорку.
 */
function applyThrottle(group: SubscriptionRow): SubscriptionRow {
  if (group.delivery_mode !== 'instant') return group;

  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS n FROM matches
        WHERE subscription_id = ? AND dup_of_match_id IS NULL AND created_at >= ?`,
    )
    .get(group.id, nowSec() - 3600) as { n: number };

  if (row.n <= THROTTLE_PER_HOUR) return group;

  getDb()
    .prepare("UPDATE subscriptions SET delivery_mode = 'digest' WHERE id = ?")
    .run(group.id);
  publish({ type: 'throttled', subscriptionId: group.id }, group.user_id);

  return { ...group, delivery_mode: 'digest' };
}

export function markNotified(matchIds: number[]): void {
  if (matchIds.length === 0) return;
  const placeholders = matchIds.map(() => '?').join(',');
  getDb()
    .prepare(`UPDATE matches SET notified_at = ? WHERE id IN (${placeholders})`)
    .run(nowSec(), ...matchIds);
}

/**
 * Пропускает всё, что ещё не ушло в Telegram: совпадения остаются в ленте и архиве,
 * но ни уведомлением, ни сводкой больше не придут. Нужно при возврате из `silent`:
 * то, что копилось до тишины, не должно вывалиться пачкой, приходит только новое.
 */
export function skipPending(subscriptionId: number): number {
  const ids = pendingMatches(subscriptionId).map((match) => match.id);
  markNotified(ids);
  return ids.length;
}

/** Совпадения, которые ещё никого не уведомили. */
export function pendingMatches(subscriptionId: number): MatchRow[] {
  return getDb()
    .prepare(
      `SELECT * FROM matches
        WHERE subscription_id = ? AND notified_at IS NULL AND dup_of_match_id IS NULL
        ORDER BY created_at`,
    )
    .all(subscriptionId) as MatchRow[];
}
