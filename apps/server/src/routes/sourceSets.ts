import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentUser } from '../auth/plugin.js';
import { userCanUseSource } from '../db/sources.js';
import { ownedSubscription, readableSubscription } from '../auth/access.js';
import {
  addSourceToSet,
  attachSet,
  createSourceSet,
  deleteSourceSet,
  detachSet,
  getOwnedSourceSet,
  getReadableSourceSet,
  getUsableSourceSet,
  listSetsOfSubscription,
  listSourceSets,
  removeSourceFromSet,
  renameSourceSet,
  setSourceSetShared,
  sourcesInSet,
} from '../db/sourceSets.js';

const nameBody = z.object({ name: z.string().trim().min(1).max(100) });
const patchBody = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  is_shared: z.boolean().optional(),
});
const sourceBody = z.object({ source_id: z.number().int().positive() });
const setBody = z.object({ source_set_id: z.number().int().positive() });

export async function sourceSetRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/source-sets', async (request) => listSourceSets(currentUser(request).id));

  app.post('/api/source-sets', async (request, reply) => {
    const body = nameBody.parse(request.body);
    reply.code(201);
    return createSourceSet(currentUser(request).id, body.name);
  });

  // Состав читают и те, кому набор доступен только как общий (иначе его нельзя
  // осмотреть перед подключением), и участники подписки, к которой он подключён.
  // Правка по-прежнему только у владельца.
  app.get<{ Params: { id: string } }>('/api/source-sets/:id/sources', async (request, reply) => {
    const set = getReadableSourceSet(Number(request.params.id), currentUser(request).id);
    if (!set) return reply.code(404).send({ error: 'Набор не найден' });
    return sourcesInSet(set.id);
  });

  app.patch<{ Params: { id: string } }>('/api/source-sets/:id', async (request, reply) => {
    const set = owned(request, Number(request.params.id));
    if (!set) return reply.code(404).send({ error: 'Набор не найден' });

    const body = patchBody.parse(request.body);
    if (body.name !== undefined) renameSourceSet(set.id, body.name);
    if (body.is_shared !== undefined) setSourceSetShared(set.id, body.is_shared);

    return getOwnedSourceSet(set.id, currentUser(request).id);
  });

  app.delete<{ Params: { id: string } }>('/api/source-sets/:id', async (request, reply) => {
    const set = owned(request, Number(request.params.id));
    if (set) deleteSourceSet(set.id);
    reply.code(204);
  });

  app.post<{ Params: { id: string } }>('/api/source-sets/:id/sources', async (request, reply) => {
    const user = currentUser(request);
    const set = owned(request, Number(request.params.id));
    if (!set) return reply.code(404).send({ error: 'Набор не найден' });

    const { source_id: sourceId } = sourceBody.parse(request.body);
    // Положить в набор можно только источник, уже видимый пользователю.
    if (!userCanUseSource(user.id, sourceId)) {
      return reply.code(404).send({ error: 'Источник не найден' });
    }

    addSourceToSet(set.id, sourceId);
    reply.code(201);
    return sourcesInSet(set.id);
  });

  app.delete<{ Params: { id: string; sourceId: string } }>(
    '/api/source-sets/:id/sources/:sourceId',
    async (request, reply) => {
      const set = owned(request, Number(request.params.id));
      if (!set) return reply.code(404).send({ error: 'Набор не найден' });
      removeSourceFromSet(set.id, Number(request.params.sourceId));
      reply.code(204);
    },
  );

  /** Наборы, подключённые к подписке. */
  app.get<{ Params: { id: string } }>(
    '/api/subscriptions/:id/source-sets',
    async (request, reply) => {
      const subscription = readableSubscription(
        reply,
        Number(request.params.id),
        currentUser(request).id,
      );
      if (!subscription) return reply;
      return listSetsOfSubscription(subscription.id);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/subscriptions/:id/source-sets',
    async (request, reply) => {
      const user = currentUser(request);
      const subscription = ownedSubscription(reply, Number(request.params.id), user.id);
      if (!subscription) return reply;

      const { source_set_id: setId } = setBody.parse(request.body);
      if (!getUsableSourceSet(setId, user.id)) {
        return reply.code(404).send({ error: 'Набор не найден' });
      }

      attachSet(subscription.id, setId);
      reply.code(201);
      return listSetsOfSubscription(subscription.id);
    },
  );

  app.delete<{ Params: { id: string; setId: string } }>(
    '/api/subscriptions/:id/source-sets/:setId',
    async (request, reply) => {
      const subscription = ownedSubscription(
        reply,
        Number(request.params.id),
        currentUser(request).id,
      );
      if (!subscription) return reply;
      detachSet(subscription.id, Number(request.params.setId));
      reply.code(204);
    },
  );
}

function owned(request: Parameters<typeof currentUser>[0], id: number) {
  return getOwnedSourceSet(id, currentUser(request).id);
}
