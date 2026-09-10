import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  duplicatesOf,
  markAllRead,
  markRead,
  queryMatches,
  unreadStats,
} from '../db/matchesQuery.js';
import { getMatch } from '../db/repo.js';
import { floodWaitUntil } from '../telegram/queue.js';
import { hasSession } from '../telegram/client.js';

const listQuery = z.object({
  groupId: z.coerce.number().int().positive().optional(),
  sourceId: z.coerce.number().int().positive().optional(),
  unread: z.enum(['0', '1']).optional(),
  q: z.string().trim().optional(),
  from: z.coerce.number().int().optional(),
  to: z.coerce.number().int().optional(),
  cursor: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export async function matchRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/matches', async (request) => {
    const query = listQuery.parse(request.query);
    return queryMatches({
      searchGroupId: query.groupId,
      sourceId: query.sourceId,
      unreadOnly: query.unread === '1',
      query: query.q,
      from: query.from,
      to: query.to,
      cursor: query.cursor,
      limit: query.limit,
    });
  });

  app.get<{ Params: { id: string } }>('/api/matches/:id/duplicates', async (request, reply) => {
    const id = Number(request.params.id);
    if (!getMatch(id)) return reply.code(404).send({ error: 'Совпадение не найдено' });
    return duplicatesOf(id);
  });

  app.post<{ Params: { id: string } }>('/api/matches/:id/read', async (request, reply) => {
    markRead(Number(request.params.id));
    reply.code(204);
  });

  app.post<{ Querystring: { groupId?: string } }>('/api/matches/read-all', async (request) => {
    const groupId = request.query.groupId ? Number(request.query.groupId) : undefined;
    return { updated: markAllRead(groupId) };
  });

  app.get('/api/stats', async () => ({
    ...unreadStats(),
    floodWaitUntil: floodWaitUntil(),
    hasSession: hasSession(),
  }));
}
