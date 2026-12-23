import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import {
  findSourceByUsername,
  getBoundSource,
  getSource,
  linkSource,
  listSources,
  listUserSources,
  unlinkSource,
  userCanUseSource,
} from '../db/sources.js';
import { currentUser } from '../auth/plugin.js';
import { ownedBinding, ownedSubscription, readableSubscription } from '../auth/access.js';
import { nowSec } from '../db/types.js';
import { parseSourceInput, UnsupportedSourceError } from '../telegram/link.js';
import { resolveSource } from '../telegram/resolve.js';
import { storedError } from '../telegram/errors.js';
import { renderError } from '../i18n/errors.js';
import { testSource } from '../poller/processSource.js';
import { publish } from '../notify/feed.js';
import { FloodWaitPause } from '../telegram/queue.js';

const createBody = z.object({
  /** Ссылка на группу — новый источник или уже известный, определяется по адресу. */
  input: z.string().trim().min(1).optional(),
  /** Явный выбор существующего источника из другой группы поиска. */
  source_id: z.number().int().positive().optional(),
});

const updateBody = z.object({
  enabled: z.boolean().optional(),
  use_own_keywords_only: z.boolean().optional(),
});

export async function sourceRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Params: { id: string } }>('/api/subscriptions/:id/sources', async (request, reply) => {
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
    return listSources(subscriptionId);
  });

  /**
   * Источники, которые пользователь уже добавлял в свои группы.
   * Чужие сюда не попадают: список показал бы, за чем следят другие.
   */
  app.get('/api/sources', async (request) => listUserSources(currentUser(request).id));

  app.post<{ Params: { id: string } }>('/api/subscriptions/:id/sources', async (request, reply) => {
    const subscriptionId = Number(request.params.id);
    const user = currentUser(request);
    if (!ownedSubscription(reply, subscriptionId, user.id, 'Группа поиска не найдена'))
      return reply;

    const body = createBody.parse(request.body);

    if (body.source_id !== undefined) {
      // Привязать по id можно только источник, уже видимый пользователю: иначе
      // перебором id вскрывались бы чужие источники.
      if (!userCanUseSource(user.id, body.source_id)) {
        return reply.code(404).send({ error: 'Источник не найден' });
      }
      return link(reply, subscriptionId, body.source_id);
    }

    if (!body.input) {
      return reply.code(400).send({ error: 'Укажите ссылку или выберите существующий источник' });
    }

    // Проверяем формат до обращения к Telegram: приватную ссылку нет смысла резолвить.
    let username: string;
    try {
      username = parseSourceInput(body.input).username;
    } catch (error) {
      if (error instanceof UnsupportedSourceError) {
        return reply.code(400).send({ error: renderError(error.stored, request.locale) });
      }
      throw error;
    }

    // Тот же канал уже заведён в другой группе — переиспользуем запись, а не
    // создаём вторую: иначе Telegram опрашивался бы дважды за тик.
    const known = findSourceByUsername(username);
    if (known) return link(reply, subscriptionId, known.id);

    const info = getDb()
      .prepare('INSERT INTO sources (input, username, created_at) VALUES (?, ?, ?)')
      .run(body.input, username, nowSec());

    const sourceId = Number(info.lastInsertRowid);
    // Первое подключение само прогонит свежую историю, отдельный backfill не нужен.
    const bindingId = linkSource(subscriptionId, sourceId, { backfill: false });

    const source = getSource(sourceId);
    if (!source) return reply.code(500).send({ error: 'Не удалось создать источник' });

    const outcome = await resolveSource(source);
    publish({ type: 'source-status', sourceId, status: outcome.status });

    reply.code(201);
    return getBoundSource(bindingId);
  });

  app.post<{ Params: { id: string } }>('/api/sources/:id/resolve', async (request, reply) => {
    const sourceId = Number(request.params.id);
    if (!userCanUseSource(currentUser(request).id, sourceId)) {
      return reply.code(404).send({ error: 'Источник не найден' });
    }
    const source = getSource(sourceId);
    if (!source) return reply.code(404).send({ error: 'Источник не найден' });

    const outcome = await resolveSource(source);
    publish({ type: 'source-status', sourceId: source.id, status: outcome.status });
    return getSource(source.id);
  });

  /** Настройки привязки, а не самого источника: они у каждой группы свои. */
  app.patch<{ Params: { bindingId: string } }>(
    '/api/bindings/:bindingId',
    async (request, reply) => {
      const bindingId = Number(request.params.bindingId);
      if (!ownedBinding(reply, bindingId, currentUser(request).id)) return reply;

      const body = updateBody.parse(request.body);
      const fields: string[] = [];
      const values: unknown[] = [];
      for (const [key, value] of Object.entries(body)) {
        if (value === undefined) continue;
        fields.push(`${key} = ?`);
        values.push(value ? 1 : 0);
      }
      if (fields.length > 0) {
        getDb()
          .prepare(`UPDATE subscription_sources SET ${fields.join(', ')} WHERE id = ?`)
          .run(...values, bindingId);
      }
      return getBoundSource(bindingId);
    },
  );

  /**
   * Убирает источник из группы поиска. Из остальных групп он никуда не денется —
   * удаляется только сама привязка, её совпадения и локальные слова.
   */
  app.delete<{ Params: { bindingId: string } }>(
    '/api/bindings/:bindingId',
    async (request, reply) => {
      const bindingId = Number(request.params.bindingId);
      if (!ownedBinding(reply, bindingId, currentUser(request).id)) return reply;
      unlinkSource(bindingId);
      reply.code(204);
    },
  );

  app.post<{ Params: { bindingId: string } }>(
    '/api/bindings/:bindingId/test',
    async (request, reply) => {
      const binding = ownedBinding(
        reply,
        Number(request.params.bindingId),
        currentUser(request).id,
      );
      if (!binding) return reply;
      if (binding.status !== 'ok') {
        return reply.code(409).send({
          error: binding.last_error
            ? renderError(binding.last_error, request.locale)
            : 'Источник ещё не готов',
        });
      }

      const source = getSource(binding.source_id);
      if (!source) return reply.code(404).send({ error: 'Источник не найден' });

      try {
        return { hits: await testSource(source, binding) };
      } catch (error) {
        if (error instanceof FloodWaitPause) {
          return reply.code(429).send({ error: renderError(error.stored, request.locale) });
        }
        return reply.code(502).send({ error: renderError(storedError(error), request.locale) });
      }
    },
  );

  /** Внеочередная проверка: не ждать расписания. */
  app.post<{ Params: { id: string } }>('/api/sources/:id/check-now', async (request, reply) => {
    const sourceId = Number(request.params.id);
    if (!userCanUseSource(currentUser(request).id, sourceId)) {
      return reply.code(404).send({ error: 'Источник не найден' });
    }
    const source = getSource(sourceId);
    if (!source) return reply.code(404).send({ error: 'Источник не найден' });
    getDb().prepare('UPDATE sources SET next_check_at = 0 WHERE id = ?').run(source.id);
    reply.code(202);
    return { queued: true };
  });
}

/**
 * Привязывает уже известный источник к группе поиска.
 *
 * Новой группе нужна свежая история: общий курсор источника давно ушёл вперёд,
 * и без разовой догонки группа молчала бы до следующего поста.
 */
function link(reply: FastifyReply, subscriptionId: number, sourceId: number) {
  const already = getDb()
    .prepare('SELECT id FROM subscription_sources WHERE subscription_id = ? AND source_id = ?')
    .get(subscriptionId, sourceId);

  const bindingId = linkSource(subscriptionId, sourceId, { backfill: true });
  reply.code(already ? 200 : 201);
  return getBoundSource(bindingId);
}
