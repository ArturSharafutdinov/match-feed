import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentUser } from '../auth/plugin.js';
import { ownedSubscription } from '../auth/access.js';
import { getDb } from '../db/index.js';
import { queueBackfill } from '../db/backfill.js';
import {
  createConsumer,
  deleteConsumer,
  getConsumer,
  listConsumers,
  revokeConsumer,
  summarize,
} from '../db/consumers.js';

const createBody = z.object({ name: z.string().trim().min(1).max(60) });

/**
 * Управление потребителями данных из веб-интерфейса. Токены выпускает и
 * отзывает владелец подписки; сама выдача постов устроена отдельно (export.ts).
 */
export async function consumerRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Params: { id: string } }>(
    '/api/subscriptions/:id/consumers',
    async (request, reply) => {
      const subscription = ownedSubscription(
        reply,
        Number(request.params.id),
        currentUser(request).id,
      );
      if (!subscription) return reply;

      return {
        consumers: listConsumers(subscription.id),
        backfill: backfillProgress(subscription.id),
      };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/subscriptions/:id/consumers',
    async (request, reply) => {
      const subscription = ownedSubscription(
        reply,
        Number(request.params.id),
        currentUser(request).id,
      );
      if (!subscription) return reply;

      const { name } = createBody.parse(request.body);
      const { consumer, token } = createConsumer(subscription.id, name);

      reply.code(201);
      // Токен виден только здесь: в базе лежит лишь его хэш.
      return { consumer: summarize(consumer), token };
    },
  );

  app.post<{ Params: { id: string } }>('/api/consumers/:id/revoke', async (request, reply) => {
    const consumer = ownedConsumer(request.params.id, currentUser(request).id);
    if (!consumer) return reply.code(404).send({ error: 'Потребитель не найден' });

    revokeConsumer(consumer.id);
    reply.code(204);
  });

  app.delete<{ Params: { id: string } }>('/api/consumers/:id', async (request, reply) => {
    const consumer = ownedConsumer(request.params.id, currentUser(request).id);
    if (!consumer) return reply.code(404).send({ error: 'Потребитель не найден' });

    deleteConsumer(consumer.id);
    reply.code(204);
  });

  /** Повторить выгрузку для источников, где она не начиналась или упала. */
  app.post<{ Params: { id: string } }>(
    '/api/subscriptions/:id/backfill',
    async (request, reply) => {
      const subscription = ownedSubscription(
        reply,
        Number(request.params.id),
        currentUser(request).id,
      );
      if (!subscription) return reply;

      reply.code(202);
      return { queued: queueBackfill(subscription.id) };
    },
  );
}

/** Потребитель, если он принадлежит подписке пользователя; чужой выглядит как несуществующий. */
function ownedConsumer(rawId: string, userId: number) {
  const consumer = getConsumer(Number(rawId));
  if (!consumer) return null;

  const owner = getDb()
    .prepare('SELECT user_id FROM subscriptions WHERE id = ?')
    .get(consumer.subscription_id) as { user_id: number } | undefined;
  return owner?.user_id === userId ? consumer : null;
}

interface BackfillProgress {
  /** Связей, для которых выгрузка вообще запрашивалась. */
  total: number;
  done: number;
  active: number;
  failed: number;
}

/** Сводка по выгрузке подписки для интерфейса. */
function backfillProgress(subscriptionId: number): BackfillProgress {
  const rows = getDb()
    .prepare(
      `SELECT backfill_state AS state, COUNT(*) AS n
         FROM subscription_sources
        WHERE subscription_id = ? AND backfill_state != 'none'
        GROUP BY backfill_state`,
    )
    .all(subscriptionId) as Array<{ state: string; n: number }>;

  const by = (state: string) => rows.find((row) => row.state === state)?.n ?? 0;
  return {
    total: rows.reduce((sum, row) => sum + row.n, 0),
    done: by('done'),
    active: by('pending') + by('running'),
    failed: by('failed'),
  };
}
