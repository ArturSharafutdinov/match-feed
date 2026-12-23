import { getDb } from '../db/index.js';
import { getAccess, listMemberships, updateMember, type MemberRow } from '../db/members.js';
import { listSubscriptions } from '../db/subscriptions.js';
import { nowSec, type SubscriptionRow } from '../db/types.js';
import { skipPendingForMember } from '../notify/dispatch.js';
import { publish } from '../notify/feed.js';

/**
 * Состояние подписок глазами пользователя и его переключение.
 *
 * Общее для веб-приложения и бота: правило «включение после паузы ловит только
 * новое» должно быть в одном месте, иначе два интерфейса разойдутся в том, что
 * значит «включить».
 */

export interface SubscriptionStatus {
  id: number;
  name: string;
  /**
   * Приходит ли человеку новое. Для своей подписки это её включённость, для чужой —
   * включена ли она у самого участника и не остановил ли её владелец.
   */
  active: boolean;
  own: boolean;
  /** Владелец чужой подписки. У своей — null. */
  ownerName: string | null;
  /** Чужую подписку остановил владелец: участник ничего изменить не может. */
  pausedByOwner: boolean;
}

/**
 * Отсечка для включённой после паузы подписки: сообщения старше неё совпадениями
 * не считаются. Возвращает `null`, если отсечку менять не нужно, то есть подписка
 * не включается из выключенного состояния.
 */
export function resumedAtOnEnable(wasEnabled: number, enable: boolean): number | null {
  return enable && wasEnabled === 0 ? nowSec() : null;
}

/**
 * Все подписки пользователя вместе со статусом: сначала свои, затем чужие, в каждой
 * группе активные выше остановленных. Порядок внутри группы сохраняется.
 */
export function listStatuses(userId: number): SubscriptionStatus[] {
  const own = listSubscriptions(userId).map((subscription): SubscriptionStatus => ({
    id: subscription.id,
    name: subscription.name,
    active: subscription.enabled === 1,
    own: true,
    ownerName: null,
    pausedByOwner: false,
  }));

  const shared = listMemberships(userId).map(
    ({ subscription, member, owner_name: ownerName }): SubscriptionStatus => {
      const pausedByOwner = subscription.enabled === 0;
      return {
        id: subscription.id,
        name: subscription.name,
        active: member.enabled === 1 && !pausedByOwner,
        own: false,
        ownerName,
        pausedByOwner,
      };
    },
  );

  const byActivity = (a: SubscriptionStatus, b: SubscriptionStatus): number =>
    Number(b.active) - Number(a.active);
  return [...own.sort(byActivity), ...shared.sort(byActivity)];
}

export type SetActiveResult =
  | { ok: true; status: SubscriptionStatus; changed: boolean }
  | { ok: false; reason: 'not_found' | 'paused_by_owner' };

/**
 * Включает или выключает подписку для пользователя.
 *
 * Запрос задаёт целевое состояние, а не «переключить»: повторное нажатие кнопки
 * или устаревшая кнопка ничего не ломают и не переключают подписку обратно.
 * Для своей подписки меняется сама подписка, для чужой — только личное
 * «заглушить для меня», остальных участников и владельца это не затрагивает.
 */
export function setActive(
  userId: number,
  subscriptionId: number,
  active: boolean,
): SetActiveResult {
  const access = getAccess(subscriptionId, userId);
  if (!access) return { ok: false, reason: 'not_found' };

  let changed: boolean;
  if (access.role === 'owner') {
    changed = setOwnerEnabled(access.subscription, active);
  } else {
    // Остановленную владельцем подписку участник не трогает: ни включить её, ни
    // заглушить. Иначе его выбор молча потерялся бы за паузой владельца.
    if (access.subscription.enabled === 0) return { ok: false, reason: 'paused_by_owner' };
    changed = setMemberEnabled(access.member, active);
  }

  if (changed) {
    // Открытая вкладка приложения узнает об изменении сама, без перезагрузки.
    publish({ type: 'subscription-changed', subscriptionId }, userId);
  }

  const status = listStatuses(userId).find((candidate) => candidate.id === subscriptionId);
  // Подписка могла исчезнуть между проверкой и чтением только при гонке с удалением.
  if (!status) return { ok: false, reason: 'not_found' };
  return { ok: true, status, changed };
}

function setOwnerEnabled(subscription: SubscriptionRow, active: boolean): boolean {
  if ((subscription.enabled === 1) === active) return false;

  getDb()
    .prepare(
      'UPDATE subscriptions SET enabled = ?, resumed_at = COALESCE(?, resumed_at) WHERE id = ?',
    )
    .run(active ? 1 : 0, resumedAtOnEnable(subscription.enabled, active), subscription.id);
  return true;
}

function setMemberEnabled(member: MemberRow, active: boolean): boolean {
  if ((member.enabled === 1) === active) return false;

  updateMember(member.id, { enabled: active });
  // Накопленное к моменту, когда участник заглушил подписку, в Telegram уже не уходит:
  // при включении придёт только новое, а не пачка пропущенного.
  if (!active) skipPendingForMember(member.id);
  return true;
}
