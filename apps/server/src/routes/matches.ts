import type { Stats } from '../../../../shared/api.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  duplicatesOf,
  markAllRead,
  markRead,
  queryMatches,
  readableMatch,
  unreadStats,
} from '../db/matchesQuery.js';
import { currentUser } from '../auth/plugin.js';
import { ApiError } from '../i18n/api.js';
import { floodWaitUntil } from '../telegram/queue.js';
import { hasSession } from '../telegram/client.js';

const listQuery = z.object({
  subscriptionId: z.coerce.number().int().positive().optional(),
  sourceId: z.coerce.number().int().positive().optional(),
  unread: z.enum(['0', '1']).optional(),
  q: z.string().trim().optional(),
  from: z.coerce.number().int().optional(),
  to: z.coerce.number().int().optional(),
  cursor: z
    .string()
    .regex(/^\d+\.\d+$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export async function matchRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/matches', async (request) => {
    const query = listQuery.parse(request.query);
    return queryMatches({
      userId: currentUser(request).id,
      subscriptionId: query.subscriptionId,
      sourceId: query.sourceId,
      unreadOnly: query.unread === '1',
      query: query.q,
      from: query.from,
      to: query.to,
      cursor: query.cursor,
      limit: query.limit,
    });
  });

  app.get<{ Params: { id: string } }>('/api/matches/:id/duplicates', async (request) => {
    const id = Number(request.params.id);
    const userId = currentUser(request).id;
    // Someone else’s match answers like a missing one.
    if (!readableMatch(id, userId)) throw new ApiError(404, (t) => t.matchNotFound);
    return duplicatesOf(id, userId);
  });

  app.post<{ Params: { id: string } }>('/api/matches/:id/read', async (request, reply) => {
    markRead(Number(request.params.id), currentUser(request).id);
    reply.code(204);
  });

  app.post<{ Querystring: { subscriptionId?: string } }>(
    '/api/matches/read-all',
    async (request) => {
      const subscriptionId = request.query.subscriptionId
        ? Number(request.query.subscriptionId)
        : undefined;
      return { updated: markAllRead(currentUser(request).id, subscriptionId) };
    },
  );

  app.get('/api/stats', async (request): Promise<Stats> => ({
    ...unreadStats(currentUser(request).id),
    floodWaitUntil: floodWaitUntil(),
    hasSession: hasSession(),
  }));
}
