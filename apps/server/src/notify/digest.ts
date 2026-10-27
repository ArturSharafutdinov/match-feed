import { listAllSubscriptions } from '../db/repo.js';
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
  for (const group of listAllSubscriptions()) {
    if (group.delivery_mode === 'silent') continue;
    if (isQuietNow(parseQuietHours(group.quiet_hours))) continue;
    if (!isDue(group)) continue;

    const pending = pendingMatches(group.id);
    if (pending.length === 0) {
      // Помечаем время всё равно, чтобы пустые группы не проверялись каждую минуту.
      setLastDigestAt(group.id);
      continue;
    }

    const matchIds = pending.map((match) => match.id);
    markNotified(matchIds);
    setLastDigestAt(group.id);
    publish(
      { type: 'digest', subscriptionId: group.id, count: matchIds.length, matchIds },
      group.user_id,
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
function isDue(group: SubscriptionRow): boolean {
  if (group.delivery_mode === 'instant') return true;
  const last = Number(getState(lastDigestKey(group.id)) ?? 0);
  return nowSec() - last >= group.digest_interval_min * 60;
}

function setLastDigestAt(groupId: number): void {
  setState(lastDigestKey(groupId), String(nowSec()));
}

function lastDigestKey(groupId: number): string {
  return `digest_last_at:${groupId}`;
}
