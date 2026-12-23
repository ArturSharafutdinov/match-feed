import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { listKeywords } from '../db/subscriptions.js';
import { getAccess } from '../db/members.js';
import { currentUser } from '../auth/plugin.js';
import { ownedSubscription, readableSubscription, READ_ONLY_MESSAGE } from '../auth/access.js';
import { nowSec, type KeywordRow } from '../db/types.js';
import { normalizeTerm } from '../matching/normalize.js';

const createBody = z.object({
  term: z.string().trim().min(1).max(100),
  kind: z.enum(['include', 'require', 'exclude']),
  /** null или отсутствие — общее слово для всей группы поиска. */
  source_id: z.number().int().positive().nullable().optional(),
});

/** За один раз можно добавить не больше стольких слов: список из подборки, а не выгрузка словаря. */
const BULK_LIMIT = 300;

const bulkBody = z.object({
  require: z.array(z.string().max(1000)).default([]),
  include: z.array(z.string().max(1000)).default([]),
  exclude: z.array(z.string().max(1000)).default([]),
});

type BulkKind = keyof z.infer<typeof bulkBody>;

type SkipReason = 'duplicate' | 'too_long' | 'only_punctuation';

const BULK_KINDS: BulkKind[] = ['require', 'include', 'exclude'];

/**
 * Добавляет общие слова подписки пачкой, в одной транзакции. Негодные слова не ломают пачку:
 * они попадают в `skipped` с причиной. Дубль считается по нормализованному виду
 * («Vue.js» и «vue js» — одно и то же слово для матчера), в пределах вида и общих слов.
 */
function addKeywordsBulk(subscriptionId: number, lists: z.infer<typeof bulkBody>) {
  const db = getDb();
  const known = new Set(
    (
      db
        .prepare('SELECT term, kind FROM keywords WHERE subscription_id = ? AND source_id IS NULL')
        .all(subscriptionId) as Array<{
        term: string;
        kind: string;
      }>
    ).map((row) => `${row.kind}\u0000${normalizeTerm(row.term)}`),
  );

  const added: KeywordRow[] = [];
  const skipped: Array<{ kind: BulkKind; term: string; reason: SkipReason }> = [];
  const insert = db.prepare(
    'INSERT INTO keywords (subscription_id, source_id, term, kind, created_at) VALUES (?, NULL, ?, ?, ?)',
  );
  const load = db.prepare('SELECT * FROM keywords WHERE id = ?');

  db.transaction(() => {
    for (const kind of BULK_KINDS) {
      for (const raw of lists[kind]) {
        const term = raw.trim();
        if (!term) continue;

        const norm = normalizeTerm(term);
        const key = `${kind}\u0000${norm}`;
        let reason: SkipReason | null = null;
        if (term.length > 100) reason = 'too_long';
        else if (!norm) reason = 'only_punctuation';
        else if (known.has(key)) reason = 'duplicate';

        if (reason) {
          skipped.push({ kind, term, reason });
          continue;
        }

        known.add(key);
        const info = insert.run(subscriptionId, term, kind, nowSec());
        added.push(load.get(Number(info.lastInsertRowid)) as KeywordRow);
      }
    }
  })();

  return { added, skipped };
}

export async function keywordRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Params: { id: string } }>('/api/subscriptions/:id/keywords', async (request, reply) => {
    const subscriptionId = Number(request.params.id);
    if (
      !readableSubscription(
        reply,
        subscriptionId,
        currentUser(request).id,
        'Группа поиска не найдена',
      )
    ) {
      return reply;
    }
    return listKeywords(subscriptionId);
  });

  app.post<{ Params: { id: string } }>(
    '/api/subscriptions/:id/keywords',
    async (request, reply) => {
      const subscriptionId = Number(request.params.id);
      if (
        !ownedSubscription(
          reply,
          subscriptionId,
          currentUser(request).id,
          'Группа поиска не найдена',
        )
      ) {
        return reply;
      }

      const body = createBody.parse(request.body);

      // Термин, от которого после нормализации ничего не остаётся, не сработает никогда.
      if (!normalizeTerm(body.term)) {
        return reply
          .code(400)
          .send({ error: 'Ключевое слово состоит только из знаков препинания' });
      }

      const sourceId = body.source_id ?? null;
      if (sourceId !== null) {
        // Источник теперь общий, поэтому проверяем не его владельца, а факт
        // привязки именно к этой группе поиска.
        const bound = getDb()
          .prepare(
            'SELECT id FROM subscription_sources WHERE subscription_id = ? AND source_id = ?',
          )
          .get(subscriptionId, sourceId);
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
        .get(subscriptionId, body.kind, body.term, sourceId);
      if (duplicate) return reply.code(409).send({ error: 'Такое ключевое слово уже есть' });

      const info = getDb()
        .prepare(
          'INSERT INTO keywords (subscription_id, source_id, term, kind, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(subscriptionId, sourceId, body.term, body.kind, nowSec());

      reply.code(201);
      return getDb()
        .prepare('SELECT * FROM keywords WHERE id = ?')
        .get(Number(info.lastInsertRowid));
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/subscriptions/:id/keywords/bulk',
    async (request, reply) => {
      const subscriptionId = Number(request.params.id);
      if (
        !ownedSubscription(
          reply,
          subscriptionId,
          currentUser(request).id,
          'Группа поиска не найдена',
        )
      ) {
        return reply;
      }

      const lists = bulkBody.parse(request.body);
      const total = lists.require.length + lists.include.length + lists.exclude.length;
      if (total > BULK_LIMIT) {
        return reply
          .code(400)
          .send({ error: `За один раз можно добавить не больше ${BULK_LIMIT} слов` });
      }

      return addKeywordsBulk(subscriptionId, lists);
    },
  );

  app.delete<{ Params: { keywordId: string } }>(
    '/api/keywords/:keywordId',
    async (request, reply) => {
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
    },
  );
}
