import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { getOwnedSubscription, getSubscription, listSubscriptions } from '../db/repo.js';
import { currentUser } from '../auth/plugin.js';
import { nowSec } from '../db/types.js';
import { unreadStats } from '../db/matchesQuery.js';
import { skipPending } from '../notify/dispatch.js';

const quietHours = z.object({ from: z.number().int().min(0).max(23), to: z.number().int().min(0).max(23) });

const createBody = z.object({
  name: z.string().trim().min(1).max(100),
});

const updateBody = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  enabled: z.boolean().optional(),
  poll_interval_sec: z.number().int().min(60).max(86400).optional(),
  delivery_mode: z.enum(['instant', 'digest', 'silent']).optional(),
  digest_interval_min: z.number().int().min(1).max(1440).optional(),
  quiet_hours: quietHours.nullable().optional(),
  dedup_window_hours: z.number().int().min(0).max(168).optional(),
  retention_days: z.number().int().min(0).max(3650).optional(),
});

export async function subscriptionRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/subscriptions', async (request) => {
    const user = currentUser(request);
    const stats = unreadStats(user.id);
    return listSubscriptions(user.id).map((group) => ({
      ...group,
      unread: stats.unreadByGroup[group.id] ?? 0,
    }));
  });

  app.post('/api/subscriptions', async (request, reply) => {
    const body = createBody.parse(request.body);
    const info = getDb()
      .prepare('INSERT INTO subscriptions (user_id, name, created_at) VALUES (?, ?, ?)')
      .run(currentUser(request).id, body.name, nowSec());
    reply.code(201);
    return getSubscription(Number(info.lastInsertRowid));
  });

  app.patch<{ Params: { id: string } }>('/api/subscriptions/:id', async (request, reply) => {
    const id = Number(request.params.id);
    const existing = getOwnedSubscription(id, currentUser(request).id);
    if (!existing) {
      return reply.code(404).send({ error: 'Подписка не найдена' });
    }

    const body = updateBody.parse(request.body);
    const fields: string[] = [];
    const values: unknown[] = [];

    // Включение после паузы — это «ловим новое», а не «разгребаем накопленное»:
    // ставим отсечку, старше которой сообщения не считаются совпадениями.
    if (body.enabled === true && existing.enabled === 0) {
      fields.push('resumed_at = ?');
      values.push(nowSec());
    }

    for (const [key, value] of Object.entries(body)) {
      if (value === undefined) continue;
      fields.push(`${key} = ?`);
      if (key === 'quiet_hours') values.push(value === null ? null : JSON.stringify(value));
      else if (typeof value === 'boolean') values.push(value ? 1 : 0);
      else values.push(value);
    }

    if (fields.length > 0) {
      getDb()
        .prepare(`UPDATE subscriptions SET ${fields.join(', ')} WHERE id = ?`)
        .run(...values, id);
    }

    // Выход из «тихо» — тот же принцип, что и после паузы: ловим новое, а не разгребаем накопленное.
    // Находки, которые копились до тишины (сводка, тихие часы), в Telegram не уходят; в ленте они остаются.
    if (existing.delivery_mode === 'silent' && body.delivery_mode !== undefined && body.delivery_mode !== 'silent') {
      skipPending(id);
    }
    return getSubscription(id);
  });

  app.delete<{ Params: { id: string } }>('/api/subscriptions/:id', async (request, reply) => {
    getDb()
      .prepare('DELETE FROM subscriptions WHERE id = ? AND user_id = ?')
      .run(Number(request.params.id), currentUser(request).id);
    reply.code(204);
  });
}
