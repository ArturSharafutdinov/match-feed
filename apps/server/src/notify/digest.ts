import { listAllSubscriptions } from '../db/subscriptions.js';
import { listAllMembers, type MemberRow } from '../db/members.js';
import { nowSec, type SubscriptionRow } from '../db/types.js';
import { getState, setState } from '../db/index.js';
import { markMemberNotified, markNotified, pendingForMember, pendingMatches } from './dispatch.js';
import { publish } from './feed.js';
import { isQuietNow, parseQuietHours } from './quietHours.js';

/**
 * Сборка сводок. Раз в интервал группы поиска забирает всё накопленное
 * и отдаёт одним событием вместо потока отдельных уведомлений.
 *
 * Сюда же попадает то, что накопилось за тихие часы у групп в режиме `instant`:
 * такие совпадения уходят первой же сводкой после окончания окна тишины.
 */

const TICK_MS = 60_000;
let timer: NodeJS.Timeout | null = null;

export function startDigestLoop(): void {
  if (timer) return;
  timer = setInterval(() => {
    try {
      runDigestTick();
    } catch (error) {
      console.error('[digest] тик упал:', (error as Error).message);
    }
  }, TICK_MS);
  timer.unref();
}

export function stopDigestLoop(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}

export function runDigestTick(): void {
  runOwnerDigests();
  runMemberDigests();
}

function runOwnerDigests(): void {
  for (const subscription of listAllSubscriptions()) {
    if (subscription.delivery_mode === 'silent') continue;
    if (isQuietNow(parseQuietHours(subscription.quiet_hours))) continue;
    if (!isDue(subscription)) continue;

    const pending = pendingMatches(subscription.id);
    if (pending.length === 0) {
      // Помечаем время всё равно, чтобы пустые группы не проверялись каждую минуту.
      setLastDigestAt(subscription.id);
      continue;
    }

    const matchIds = pending.map((match) => match.id);
    markNotified(matchIds);
    setLastDigestAt(subscription.id);
    publish(
      { type: 'digest', subscriptionId: subscription.id, count: matchIds.length, matchIds },
      subscription.user_id,
    );
  }
}

/**
 * Сводки участников: те же правила, но на их собственных настройках, и каждому
 * уходит своё событие — в его чат, а не в чат владельца.
 */
function runMemberDigests(): void {
  for (const member of listAllMembers()) {
    if (member.enabled === 0 || member.delivery_mode === 'silent') continue;
    if (isQuietNow(parseQuietHours(member.quiet_hours))) continue;
    if (!isMemberDue(member)) continue;

    const pending = pendingForMember(member.id);
    setMemberLastDigestAt(member.id);
    if (pending.length === 0) continue;

    const matchIds = pending.map((match) => match.id);
    markMemberNotified(member.id, matchIds);
    publish(
      { type: 'digest', subscriptionId: member.subscription_id, count: matchIds.length, matchIds },
      member.user_id,
    );
  }
}

function isMemberDue(member: MemberRow): boolean {
  if (member.delivery_mode === 'instant') return true;
  const last = Number(getState(memberDigestKey(member.id)) ?? 0);
  return nowSec() - last >= member.digest_interval_min * 60;
}

function setMemberLastDigestAt(memberId: number): void {
  setState(memberDigestKey(memberId), String(nowSec()));
}

function memberDigestKey(memberId: number): string {
  return `digest_last_at:m${memberId}`;
}

/**
 * Группа в режиме `instant` ждать интервала не должна: у неё в очереди может
 * лежать только то, что накопилось за тихие часы, и это надо отдать сразу.
 */
function isDue(subscription: SubscriptionRow): boolean {
  if (subscription.delivery_mode === 'instant') return true;
  const last = Number(getState(lastDigestKey(subscription.id)) ?? 0);
  return nowSec() - last >= subscription.digest_interval_min * 60;
}

function setLastDigestAt(subscriptionId: number): void {
  setState(lastDigestKey(subscriptionId), String(nowSec()));
}

function lastDigestKey(subscriptionId: number): string {
  return `digest_last_at:${subscriptionId}`;
}
