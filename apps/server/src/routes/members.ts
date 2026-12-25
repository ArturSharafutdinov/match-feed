import type { DirectoryUser, Member } from '../../../../shared/api.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentUser } from '../auth/plugin.js';
import { ownedSubscription } from '../auth/access.js';
import { ApiError } from '../i18n/api.js';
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
 * Members of a subscription. Only the owner manages the list; a member can only
 * leave, which removes the subscription from their own list.
 */
export async function memberRoutes(app: FastifyInstance): Promise<void> {
  /** People who can be invited: the names of everyone who signed in, not their data. */
  app.get('/api/users', async (request): Promise<DirectoryUser[]> =>
    listDirectory(currentUser(request).id),
  );

  app.get<{ Params: { id: string } }>(
    '/api/subscriptions/:id/members',
    async (request): Promise<Member[]> => {
      const subscription = ownedSubscription(Number(request.params.id), currentUser(request).id);
      return listMembers(subscription.id).map(
        ({ user_id: userId, name, created_at: joinedAt }) => ({
          user_id: userId,
          name,
          joined_at: joinedAt,
        }),
      );
    },
  );

  app.post<{ Params: { id: string } }>('/api/subscriptions/:id/members', async (request, reply) => {
    const owner = currentUser(request);
    const subscription = ownedSubscription(Number(request.params.id), owner.id);

    const { user_id: userId } = addBody.parse(request.body);
    if (userId === owner.id) {
      throw new ApiError(400, (t) => t.ownSubscription);
    }

    // Only someone who has signed in through the bot can be added: otherwise the
    // membership would go to a placeholder record with no chat and no person.
    const user = getUser(userId);
    if (!user || user.telegram_user_id === null) {
      throw new ApiError(404, (t) => t.userNotFound);
    }

    const { created } = addMember(subscription, userId);
    reply.code(created ? 201 : 200);
    return { user_id: userId, name: user.display_name };
  });

  app.delete<{ Params: { id: string; userId: string } }>(
    '/api/subscriptions/:id/members/:userId',
    async (request, reply) => {
      const subscription = ownedSubscription(Number(request.params.id), currentUser(request).id);
      removeMember(subscription.id, Number(request.params.userId));
      reply.code(204);
    },
  );

  /** A member leaves. Anyone else gets a quiet success: nothing reveals what exists. */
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
