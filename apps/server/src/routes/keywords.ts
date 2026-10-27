import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { listKeywords } from '../db/repo.js';
import { getAccess } from '../db/members.js';
import { currentUser } from '../auth/plugin.js';
import { ownedSubscription, readableSubscription, READ_ONLY_MESSAGE } from '../auth/access.js';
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
    if (!readableSubscription(reply, groupId, currentUser(request).id, 'Группа поиска не найдена')) {
      return reply;
    }
    return listKeywords(groupId);
  });

  app.post<{ Params: { id: string } }>('/api/subscriptions/:id/keywords', async (request, reply) => {
    const groupId = Number(request.params.id);
    if (!ownedSubscription(reply, groupId, currentUser(request).id, 'Группа поиска не найдена')) {
      return reply;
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
    const keywordId = Number(request.params.keywordId);
    const user = currentUser(request);

    const keyword = getDb()
      .prepare('SELECT subscription_id FROM keywords WHERE id = ?')
      .get(keywordId) as { subscription_id: number } | undefined;
    const access = keyword ? getAccess(keyword.subscription_id, user.id) : undefined;

    if (access?.role === 'member') {
      return reply.code(403).send({ error: READ_ONLY_MESSAGE });
    }

    // Чужое слово, как и раньше, удаляется «успешно» и без последствий.
    if (access) getDb().prepare('DELETE FROM keywords WHERE id = ?').run(keywordId);
    reply.code(204);
  });
}
