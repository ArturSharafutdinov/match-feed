import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentUser } from '../auth/plugin.js';
import { ownedSubscription } from '../auth/access.js';
import { ApiError } from '../i18n/api.js';
import { backfillProgress, queueBackfill } from '../db/backfill.js';
import {
  createConsumer,
  deleteConsumer,
  getConsumer,
  listConsumers,
  revokeConsumer,
  summarize,
} from '../db/consumers.js';
import { getSubscription } from '../db/subscriptions.js';

const createBody = z.object({ name: z.string().trim().min(1).max(60) });

/**
 * Managing data consumers from the web app. The owner of a subscription issues
 * and revokes tokens; delivering the posts is a separate API (export.ts).
 */
export async function consumerRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Params: { id: string } }>('/api/subscriptions/:id/consumers', async (request) => {
    const subscription = ownedSubscription(Number(request.params.id), currentUser(request).id);

    return {
      consumers: listConsumers(subscription.id),
      backfill: backfillProgress(subscription.id),
    };
  });

  app.post<{ Params: { id: string } }>(
    '/api/subscriptions/:id/consumers',
    async (request, reply) => {
      const subscription = ownedSubscription(Number(request.params.id), currentUser(request).id);

      const { name } = createBody.parse(request.body);
      const { consumer, token } = createConsumer(subscription.id, name);

      reply.code(201);
      // The token is visible only here: the database keeps just its hash.
      return { consumer: summarize(consumer), token };
    },
  );

  app.post<{ Params: { id: string } }>('/api/consumers/:id/revoke', async (request, reply) => {
    const consumer = ownedConsumer(request.params.id, currentUser(request).id);
    if (!consumer) throw new ApiError(404, (t) => t.consumerNotFound);

    revokeConsumer(consumer.id);
    reply.code(204);
  });

  app.delete<{ Params: { id: string } }>('/api/consumers/:id', async (request, reply) => {
    const consumer = ownedConsumer(request.params.id, currentUser(request).id);
    if (!consumer) throw new ApiError(404, (t) => t.consumerNotFound);

    deleteConsumer(consumer.id);
    reply.code(204);
  });

  /** Retries the history backfill for sources where it never started or failed. */
  app.post<{ Params: { id: string } }>(
    '/api/subscriptions/:id/backfill',
    async (request, reply) => {
      const subscription = ownedSubscription(Number(request.params.id), currentUser(request).id);

      reply.code(202);
      return { queued: queueBackfill(subscription.id) };
    },
  );
}

/** The consumer, if it belongs to the user’s subscription; someone else’s does not exist. */
function ownedConsumer(rawId: string, userId: number) {
  const consumer = getConsumer(Number(rawId));
  if (!consumer) return null;

  const owner = getSubscription(consumer.subscription_id);
  return owner?.user_id === userId ? consumer : null;
}
