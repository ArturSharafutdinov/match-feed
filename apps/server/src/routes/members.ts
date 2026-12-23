import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentUser } from '../auth/plugin.js';
import { ownedSubscription } from '../auth/access.js';
import { getUser } from '../auth/users.js';
import {
  addMember,
  getMembership,
  listDirectory,
  listMembers,
  removeMember,
} from '../db/members.js';

const addBody = z.object({ user_id: z.number().int().positive() });

/**
 * Участники подписки. Список и состав меняет только владелец; сам участник
 * может лишь отключиться — подписка перестаёт быть у него в списке.
 */
export async function memberRoutes(app: FastifyInstance): Promise<void> {
  /** Люди, которых можно позвать. Видны имена всех вошедших, но не их подписки. */
  app.get('/api/users', async (request) => listDirectory(currentUser(request).id));

  app.get<{ Params: { id: string } }>('/api/subscriptions/:id/members', async (request, reply) => {
    const subscription = ownedSubscription(
      reply,
      Number(request.params.id),
      currentUser(request).id,
    );
    if (!subscription) return reply;
    return listMembers(subscription.id).map(({ user_id: userId, name, created_at: joinedAt }) => ({
      user_id: userId,
      name,
      joined_at: joinedAt,
    }));
  });

  app.post<{ Params: { id: string } }>('/api/subscriptions/:id/members', async (request, reply) => {
    const owner = currentUser(request);
    const subscription = ownedSubscription(reply, Number(request.params.id), owner.id);
    if (!subscription) return reply;

    const { user_id: userId } = addBody.parse(request.body);
    if (userId === owner.id) {
      return reply.code(400).send({ error: 'Это ваша подписка, добавлять себя не нужно' });
    }

    // Звать можно только того, кто уже вошёл через бота: иначе подписка достанется
    // записи-заглушке, у которой нет ни чата, ни человека.
    const user = getUser(userId);
    if (!user || user.telegram_user_id === null) {
      return reply.code(404).send({ error: 'Пользователь не найден' });
    }

    const { created } = addMember(subscription, userId);
    reply.code(created ? 201 : 200);
    return { user_id: userId, name: user.display_name };
  });

  app.delete<{ Params: { id: string; userId: string } }>(
    '/api/subscriptions/:id/members/:userId',
    async (request, reply) => {
      const subscription = ownedSubscription(
        reply,
        Number(request.params.id),
        currentUser(request).id,
      );
      if (!subscription) return reply;
      removeMember(subscription.id, Number(request.params.userId));
      reply.code(204);
    },
  );

  /** Участник отключается сам. Для постороннего — тихий успех: по ответу не видно, есть ли такая подписка. */
  app.delete<{ Params: { id: string } }>(
    '/api/subscriptions/:id/membership',
    async (request, reply) => {
      const subscriptionId = Number(request.params.id);
      const user = currentUser(request);
      if (getMembership(subscriptionId, user.id)) removeMember(subscriptionId, user.id);
      reply.code(204);
    },
  );
}
