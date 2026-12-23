import { getDb } from '../db/index.js';
import { listMemberRows, type MemberRow } from '../db/members.js';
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

export function dispatchMatch(subscription: SubscriptionRow, match: MatchRow): void {
  dispatchToOwner(subscription, match);
  dispatchToMembers(subscription, match);
}

function dispatchToOwner(subscription: SubscriptionRow, match: MatchRow): void {
  const owner = subscription.user_id;

  const effective = applyThrottle(subscription);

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
function applyThrottle(subscription: SubscriptionRow): SubscriptionRow {
  if (subscription.delivery_mode !== 'instant') return subscription;
  if (recentMatchCount(subscription.id) <= THROTTLE_PER_HOUR) return subscription;

  getDb()
    .prepare("UPDATE subscriptions SET delivery_mode = 'digest' WHERE id = ?")
    .run(subscription.id);
  publish({ type: 'throttled', subscriptionId: subscription.id }, subscription.user_id);

  return { ...subscription, delivery_mode: 'digest' };
}

/** Сколько оригинальных совпадений подписка дала за последний час. */
function recentMatchCount(subscriptionId: number): number {
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS n FROM matches
        WHERE subscription_id = ? AND dup_of_match_id IS NULL AND created_at >= ?`,
    )
    .get(subscriptionId, nowSec() - 3600) as { n: number };
  return row.n;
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

/**
 * Доставка участникам подписки.
 *
 * Совпадение одно на всех, а решение «уведомлять ли» у каждого своё: режим,
 * тихие часы и пауза принадлежат участнику, как и чат, куда придёт сообщение.
 * Результат записывается в `member_matches` — это и есть его личное «прочитано»
 * и «уже отправлено».
 */
function dispatchToMembers(subscription: SubscriptionRow, match: MatchRow): void {
  for (const member of listMemberRows(subscription.id)) {
    const effective = applyMemberThrottle(member, subscription);

    // Заглушенная подписка ничего не копит ни в уведомлениях, ни в непрочитанном:
    // при включении участник начнёт с чистого листа, как после паузы у владельца.
    if (effective.enabled === 0) {
      recordForMember(member.id, match.id, { read: true, notified: true });
      publishMatch(match, false, member.user_id);
      continue;
    }

    if (effective.delivery_mode === 'silent') {
      recordForMember(member.id, match.id, { read: false, notified: true });
      publishMatch(match, false, member.user_id);
      continue;
    }

    if (
      effective.delivery_mode === 'digest' ||
      isQuietNow(parseQuietHours(effective.quiet_hours))
    ) {
      recordForMember(member.id, match.id, { read: false, notified: false });
      publishMatch(match, false, member.user_id);
      continue;
    }

    recordForMember(member.id, match.id, { read: false, notified: true });
    publishMatch(match, true, member.user_id);
  }
}

/** Та же защита от потока, что и у владельца, но на настройках самого участника. */
function applyMemberThrottle(member: MemberRow, subscription: SubscriptionRow): MemberRow {
  if (member.delivery_mode !== 'instant') return member;
  if (recentMatchCount(subscription.id) <= THROTTLE_PER_HOUR) return member;

  getDb()
    .prepare("UPDATE subscription_members SET delivery_mode = 'digest' WHERE id = ?")
    .run(member.id);
  publish({ type: 'throttled', subscriptionId: subscription.id }, member.user_id);

  return { ...member, delivery_mode: 'digest' };
}

function recordForMember(
  memberId: number,
  matchId: number,
  state: { read: boolean; notified: boolean },
): void {
  getDb()
    .prepare(
      `INSERT INTO member_matches (member_id, match_id, is_read, notified_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (member_id, match_id) DO NOTHING`,
    )
    .run(memberId, matchId, state.read ? 1 : 0, state.notified ? nowSec() : null);
}

export function markMemberNotified(memberId: number, matchIds: number[]): void {
  if (matchIds.length === 0) return;
  const placeholders = matchIds.map(() => '?').join(',');
  getDb()
    .prepare(
      `UPDATE member_matches SET notified_at = ?
        WHERE member_id = ? AND match_id IN (${placeholders})`,
    )
    .run(nowSec(), memberId, ...matchIds);
}

/** Совпадения, о которых участника ещё не уведомили. */
export function pendingForMember(memberId: number): MatchRow[] {
  return getDb()
    .prepare(
      `SELECT m.* FROM member_matches mm
         JOIN matches m ON m.id = mm.match_id
        WHERE mm.member_id = ? AND mm.notified_at IS NULL AND m.dup_of_match_id IS NULL
        ORDER BY m.created_at`,
    )
    .all(memberId) as MatchRow[];
}

/** Аналог `skipPending` для участника: накопленное остаётся в ленте, но в Telegram не придёт. */
export function skipPendingForMember(memberId: number): number {
  const ids = pendingForMember(memberId).map((match) => match.id);
  markMemberNotified(memberId, ids);
  return ids.length;
}
