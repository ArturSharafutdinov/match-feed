import { listAllSubscriptions } from '../db/repo.js';
import { nowSec, type SubscriptionRow } from '../db/types.js';
import { getState, setState } from '../db/index.js';
import { markNotified, pendingMatches } from './dispatch.js';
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
