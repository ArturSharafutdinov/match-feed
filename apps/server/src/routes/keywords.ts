import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { getOwnedSubscription, listKeywords } from '../db/repo.js';
import { currentUser } from '../auth/plugin.js';
import { nowSec } from '../db/types.js';
import { normalizeTerm } from '../matching/normalize.js';

const createBody = z.object({
  term: z.string().trim().min(1).max(100),
  kind: z.enum(['include', 'require', 'exclude']),
  /** null или отсутствие — общее слово для всей группы поиска. */
  source_id: z.number().int().positive().nullable().optional(),
});

export async function keywordRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Params: { id: string } }>('/api/subscriptions/:id/keywords', async (request, reply) => {
    const groupId = Number(request.params.id);
    if (!getOwnedSubscription(groupId, currentUser(request).id)) {
      return reply.code(404).send({ error: 'Группа поиска не найдена' });
    }
    return listKeywords(groupId);
  });

  app.post<{ Params: { id: string } }>('/api/subscriptions/:id/keywords', async (request, reply) => {
    const groupId = Number(request.params.id);
    if (!getOwnedSubscription(groupId, currentUser(request).id)) {
      return reply.code(404).send({ error: 'Группа поиска не найдена' });
    }

    const body = createBody.parse(request.body);

    // Термин, от которого после нормализации ничего не остаётся, не сработает никогда.
    if (!normalizeTerm(body.term)) {
      return reply.code(400).send({ error: 'Ключевое слово состоит только из знаков препинания' });
    }

    const sourceId = body.source_id ?? null;
    if (sourceId !== null) {
      // Источник теперь общий, поэтому проверяем не его владельца, а факт
      // привязки именно к этой группе поиска.
      const bound = getDb()
        .prepare('SELECT id FROM group_sources WHERE subscription_id = ? AND source_id = ?')
        .get(groupId, sourceId);
      if (!bound) {
        return reply.code(400).send({ error: 'Источник не привязан к этой группе поиска' });
      }
    }

    const duplicate = getDb()
      .prepare(
        `SELECT id FROM keywords
          WHERE subscription_id = ? AND kind = ? AND term = ?
            AND source_id IS ?`,
      )
      .get(groupId, body.kind, body.term, sourceId);
    if (duplicate) return reply.code(409).send({ error: 'Такое ключевое слово уже есть' });

    const info = getDb()
      .prepare(
        'INSERT INTO keywords (subscription_id, source_id, term, kind, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(groupId, sourceId, body.term, body.kind, nowSec());

    reply.code(201);
    return getDb().prepare('SELECT * FROM keywords WHERE id = ?').get(Number(info.lastInsertRowid));
  });

  app.delete<{ Params: { keywordId: string } }>('/api/keywords/:keywordId', async (request, reply) => {
    getDb()
      .prepare(
        `DELETE FROM keywords
          WHERE id = ?
            AND subscription_id IN (SELECT id FROM subscriptions WHERE user_id = ?)`,
      )
      .run(Number(request.params.keywordId), currentUser(request).id);
    reply.code(204);
  });
}
