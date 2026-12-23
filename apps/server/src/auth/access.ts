import type { FastifyReply } from 'fastify';
import { getAccess } from '../db/members.js';
import { getBoundSource } from '../db/sources.js';
import type { BoundSource, SubscriptionRow } from '../db/types.js';

/**
 * Правка подписки доступна только владельцу. Участник получает отдельный отказ
 * с пояснением, а не «не найдено»: он видит подписку и вправе знать, почему
 * кнопка не сработала. Посторонний по-прежнему получает 404 — для него чужая
 * подписка и несуществующая неразличимы.
 */
export const READ_ONLY_MESSAGE =
  'Эта подписка чужая: вы можете читать её и настраивать свои уведомления, но менять источники, слова и общие настройки может только владелец';

/** Подписка для чтения: своя или та, где пользователь участник. */
export function readableSubscription(
  reply: FastifyReply,
  subscriptionId: number,
  userId: number,
  notFound = 'Подписка не найдена',
): SubscriptionRow | null {
  const access = getAccess(subscriptionId, userId);
  if (!access) {
    void reply.code(404).send({ error: notFound });
    return null;
  }
  return access.subscription;
}

/** Подписка для правки: только своя. На чужую участнику отвечает 403, постороннему 404. */
export function ownedSubscription(
  reply: FastifyReply,
  subscriptionId: number,
  userId: number,
  notFound = 'Подписка не найдена',
): SubscriptionRow | null {
  const access = getAccess(subscriptionId, userId);
  if (!access) {
    void reply.code(404).send({ error: notFound });
    return null;
  }
  if (access.role !== 'owner') {
    void reply.code(403).send({ error: READ_ONLY_MESSAGE });
    return null;
  }
  return access.subscription;
}

/** Связь источника с подпиской для правки — те же правила, что и для самой подписки. */
export function ownedBinding(
  reply: FastifyReply,
  bindingId: number,
  userId: number,
  notFound = 'Источник не найден',
): BoundSource | null {
  const binding = getBoundSource(bindingId);
  if (!binding) {
    void reply.code(404).send({ error: notFound });
    return null;
  }
  return ownedSubscription(reply, binding.subscription_id, userId, notFound) ? binding : null;
}
