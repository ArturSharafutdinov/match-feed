import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentUser } from '../auth/plugin.js';
import { userCanUseSource } from '../db/sources.js';
import { ownedSubscription, readableSubscription } from '../auth/access.js';
import { ApiError } from '../i18n/api.js';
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

  // Readable also by those who only see the set as shared (to inspect it before
  // attaching) and by members of a subscription it is attached to. Only the
  // owner can change it.
  app.get<{ Params: { id: string } }>('/api/source-sets/:id/sources', async (request) => {
    const set = getReadableSourceSet(Number(request.params.id), currentUser(request).id);
    if (!set) throw new ApiError(404, (t) => t.sourceSetNotFound);
    return sourcesInSet(set.id);
  });

  app.patch<{ Params: { id: string } }>('/api/source-sets/:id', async (request) => {
    const set = owned(request, Number(request.params.id));
    if (!set) throw new ApiError(404, (t) => t.sourceSetNotFound);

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
    if (!set) throw new ApiError(404, (t) => t.sourceSetNotFound);

    const { source_id: sourceId } = sourceBody.parse(request.body);
    // Only a source the user can already see may be put into a set.
    if (!userCanUseSource(user.id, sourceId)) {
      throw new ApiError(404, (t) => t.sourceNotFound);
    }

    addSourceToSet(set.id, sourceId);
    reply.code(201);
    return sourcesInSet(set.id);
  });

  app.delete<{ Params: { id: string; sourceId: string } }>(
    '/api/source-sets/:id/sources/:sourceId',
    async (request, reply) => {
      const set = owned(request, Number(request.params.id));
      if (!set) throw new ApiError(404, (t) => t.sourceSetNotFound);
      removeSourceFromSet(set.id, Number(request.params.sourceId));
      reply.code(204);
    },
  );

  /** Sets attached to a subscription. */
  app.get<{ Params: { id: string } }>('/api/subscriptions/:id/source-sets', async (request) => {
    const subscription = readableSubscription(Number(request.params.id), currentUser(request).id);
    return listSetsOfSubscription(subscription.id);
  });

  app.post<{ Params: { id: string } }>(
    '/api/subscriptions/:id/source-sets',
    async (request, reply) => {
      const user = currentUser(request);
      const subscription = ownedSubscription(Number(request.params.id), user.id);

      const { source_set_id: setId } = setBody.parse(request.body);
      if (!getUsableSourceSet(setId, user.id)) {
        throw new ApiError(404, (t) => t.sourceSetNotFound);
      }

      attachSet(subscription.id, setId);
      reply.code(201);
      return listSetsOfSubscription(subscription.id);
    },
  );

  app.delete<{ Params: { id: string; setId: string } }>(
    '/api/subscriptions/:id/source-sets/:setId',
    async (request, reply) => {
      const subscription = ownedSubscription(Number(request.params.id), currentUser(request).id);
      detachSet(subscription.id, Number(request.params.setId));
      reply.code(204);
    },
  );
}

function owned(request: Parameters<typeof currentUser>[0], id: number) {
  return getOwnedSourceSet(id, currentUser(request).id);
}
