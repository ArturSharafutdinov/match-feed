import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { getSubscription, listSubscriptions } from '../db/subscriptions.js';
import { queueBackfill } from '../db/backfill.js';
import {
  getAccess,
  getMember,
  listMemberships,
  memberCounts,
  updateMember,
  type MemberRow,
  type Membership,
} from '../db/members.js';
import { currentUser } from '../auth/plugin.js';
import { READ_ONLY_MESSAGE } from '../auth/access.js';
import { nowSec, type SubscriptionRow } from '../db/types.js';
import { unreadStats } from '../db/matchesQuery.js';
import { skipPending, skipPendingForMember } from '../notify/dispatch.js';
import { resumedAtOnEnable } from '../subscriptions/state.js';

const quietHours = z.object({
  from: z.number().int().min(0).max(23),
  to: z.number().int().min(0).max(23),
});

const createBody = z.object({
  name: z.string().trim().min(1).max(100),
});

const updateBody = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  enabled: z.boolean().optional(),
  poll_interval_sec: z.number().int().min(60).max(86400).optional(),
  delivery_mode: z.enum(['instant', 'digest', 'silent']).optional(),
  digest_interval_min: z.number().int().min(1).max(1440).optional(),
  quiet_hours: quietHours.nullable().optional(),
  dedup_window_hours: z.number().int().min(0).max(168).optional(),
  retention_days: z.number().int().min(0).max(3650).optional(),
  /** Глубина стартовой выгрузки истории для потребителей данных; 0 — без выгрузки. */
  backfill_days: z.number().int().min(0).max(90).optional(),
});

/**
 * Что участник вправе менять сам. Всё остальное — название, опрос, схлопывание
 * дублей, срок хранения — общее для подписки и принадлежит владельцу.
 */
const MEMBER_FIELDS = new Set(['enabled', 'delivery_mode', 'digest_interval_min', 'quiet_hours']);

/**
 * Подписка глазами участника: настройки доставки и пауза подставлены его
 * личные, поэтому интерфейс работает с ней так же, как со своей.
 * `paused_by_owner` отдельно говорит, что остановил её не он.
 */
function sharedView(subscription: SubscriptionRow, member: MemberRow, ownerName: string | null) {
  return {
    ...subscription,
    enabled: member.enabled,
    delivery_mode: member.delivery_mode,
    digest_interval_min: member.digest_interval_min,
    quiet_hours: member.quiet_hours,
    is_own: 0,
    owner_name: ownerName,
    paused_by_owner: subscription.enabled === 0 ? 1 : 0,
    member_count: 0,
  };
}

function ownView(subscription: SubscriptionRow, members: number) {
  return {
    ...subscription,
    is_own: 1,
    owner_name: null,
    paused_by_owner: 0,
    member_count: members,
  };
}

export async function subscriptionRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/subscriptions', async (request) => {
    const user = currentUser(request);
    const stats = unreadStats(user.id);
    const counts = memberCounts(user.id);

    const own = listSubscriptions(user.id).map((subscription) => ({
      ...ownView(subscription, counts.get(subscription.id) ?? 0),
      unread: stats.unreadBySubscription[subscription.id] ?? 0,
    }));
    const shared = listMemberships(user.id).map(
      ({ subscription, member, owner_name }: Membership) => ({
        ...sharedView(subscription, member, owner_name),
        unread: stats.unreadBySubscription[subscription.id] ?? 0,
      }),
    );
    return [...own, ...shared];
  });

  app.post('/api/subscriptions', async (request, reply) => {
    const body = createBody.parse(request.body);
    const info = getDb()
      .prepare('INSERT INTO subscriptions (user_id, name, created_at) VALUES (?, ?, ?)')
      .run(currentUser(request).id, body.name, nowSec());
    reply.code(201);
    return getSubscription(Number(info.lastInsertRowid));
  });

  app.patch<{ Params: { id: string } }>('/api/subscriptions/:id', async (request, reply) => {
    const id = Number(request.params.id);
    const user = currentUser(request);
    const access = getAccess(id, user.id);
    if (!access) {
      return reply.code(404).send({ error: 'Подписка не найдена' });
    }

    const body = updateBody.parse(request.body);

    if (access.role === 'member') {
      return patchAsMember(reply, access.subscription, access.member, body);
    }

    const existing = access.subscription;
    const fields: string[] = [];
    const values: unknown[] = [];

    // Включение после паузы — это «ловим новое», а не «разгребаем накопленное»:
    // ставим отсечку, старше которой сообщения не считаются совпадениями.
    const resumedAt = resumedAtOnEnable(existing.enabled, body.enabled === true);
    if (resumedAt !== null) {
      fields.push('resumed_at = ?');
      values.push(resumedAt);
    }

    for (const [key, value] of Object.entries(body)) {
      if (value === undefined) continue;
      fields.push(`${key} = ?`);
      if (key === 'quiet_hours') values.push(value === null ? null : JSON.stringify(value));
      else if (typeof value === 'boolean') values.push(value ? 1 : 0);
      else values.push(value);
    }

    if (fields.length > 0) {
      getDb()
        .prepare(`UPDATE subscriptions SET ${fields.join(', ')} WHERE id = ?`)
        .run(...values, id);
    }

    // Глубину выгрузки выставили уже после подключения источников: тем из них,
    // что ещё не выгружались, ставим выгрузку — но только если есть кому её забирать.
    if (body.backfill_days !== undefined && body.backfill_days > 0 && hasLiveConsumer(id)) {
      queueBackfill(id);
    }

    // Выход из «тихо» — тот же принцип, что и после паузы: ловим новое, а не разгребаем накопленное.
    // Находки, которые копились до тишины (сводка, тихие часы), в Telegram не уходят; в ленте они остаются.
    if (
      existing.delivery_mode === 'silent' &&
      body.delivery_mode !== undefined &&
      body.delivery_mode !== 'silent'
    ) {
      skipPending(id);
    }
    return getSubscription(id);
  });

  app.delete<{ Params: { id: string } }>('/api/subscriptions/:id', async (request, reply) => {
    const id = Number(request.params.id);
    const user = currentUser(request);
    const access = getAccess(id, user.id);

    // Участник подписку не удаляет — она не его. Отключиться он может отдельным
    // запросом, а удаление на чужое отвечает отказом с пояснением.
    if (access?.role === 'member') {
      return reply.code(403).send({ error: READ_ONLY_MESSAGE });
    }

    // Посторонний, как и раньше, получает «успех» без последствий: по ответу
    // нельзя понять, существует ли такая подписка.
    if (access) {
      getDb().prepare('DELETE FROM subscriptions WHERE id = ? AND user_id = ?').run(id, user.id);
    }
    reply.code(204);
  });
}

function hasLiveConsumer(subscriptionId: number): boolean {
  return (
    getDb()
      .prepare('SELECT 1 FROM consumers WHERE subscription_id = ? AND revoked_at IS NULL LIMIT 1')
      .get(subscriptionId) !== undefined
  );
}

/**
 * Участник меняет только своё: заглушить подписку для себя и настроить, как и
 * когда ему приходят уведомления. Правка чего-либо общего — отказ.
 */
function patchAsMember(
  reply: FastifyReply,
  subscription: SubscriptionRow,
  member: MemberRow,
  body: z.infer<typeof updateBody>,
) {
  const foreign = Object.entries(body).filter(
    ([key, value]) => value !== undefined && !MEMBER_FIELDS.has(key),
  );
  if (foreign.length > 0) {
    return reply.code(403).send({ error: READ_ONLY_MESSAGE });
  }

  updateMember(member.id, {
    enabled: body.enabled,
    delivery_mode: body.delivery_mode,
    digest_interval_min: body.digest_interval_min,
    quiet_hours: body.quiet_hours,
  });

  // Накопленное к моменту, когда участник заглушил подписку или вышел из «тихо»,
  // в Telegram не уходит — по тому же принципу, что и у владельца.
  const leavesSilent =
    member.delivery_mode === 'silent' &&
    body.delivery_mode !== undefined &&
    body.delivery_mode !== 'silent';
  if (leavesSilent || (body.enabled === false && member.enabled === 1)) {
    skipPendingForMember(member.id);
  }

  const fresh = getMember(member.id) ?? member;
  const owner = getDb()
    .prepare('SELECT display_name FROM users WHERE id = ?')
    .get(subscription.user_id) as { display_name: string | null } | undefined;
  return sharedView(subscription, fresh, owner?.display_name ?? null);
}
