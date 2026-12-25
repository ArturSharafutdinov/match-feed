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
  sourceAudience,
  unlinkSource,
  userCanUseSource,
} from '../db/sources.js';
import { currentUser } from '../auth/plugin.js';
import { ownedBinding, ownedSubscription, readableSubscription } from '../auth/access.js';
import { ApiError } from '../i18n/api.js';
import { nowSec } from '../db/types.js';
import { parseSourceInput, UnsupportedSourceError } from '../telegram/link.js';
import { resolveSource } from '../telegram/resolve.js';
import { storedError } from '../telegram/errors.js';
import { renderError } from '../i18n/errors.js';
import { testSource } from '../poller/processSource.js';
import { publish } from '../notify/feed.js';
import { FloodWaitPause } from '../telegram/queue.js';

const createBody = z.object({
  /** A link to a group or channel; the address tells whether the source is known. */
  input: z.string().trim().min(1).optional(),
  /** An explicit choice of a source from another subscription. */
  source_id: z.number().int().positive().optional(),
});

const updateBody = z.object({
  enabled: z.boolean().optional(),
  use_own_keywords_only: z.boolean().optional(),
});

export async function sourceRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Params: { id: string } }>('/api/subscriptions/:id/sources', async (request) => {
    const subscriptionId = Number(request.params.id);
    readableSubscription(subscriptionId, currentUser(request).id);
    return listSources(subscriptionId);
  });

  /**
   * Sources the user has added to any of their subscriptions. Other people’s are
   * left out: the list would reveal what they follow.
   */
  app.get('/api/sources', async (request) => listUserSources(currentUser(request).id));

  app.post<{ Params: { id: string } }>('/api/subscriptions/:id/sources', async (request, reply) => {
    const subscriptionId = Number(request.params.id);
    const user = currentUser(request);
    ownedSubscription(subscriptionId, user.id);

    const body = createBody.parse(request.body);

    if (body.source_id !== undefined) {
      // Only a source the user can already see may be added by id; otherwise
      // other people’s sources could be discovered by trying ids.
      if (!userCanUseSource(user.id, body.source_id)) {
        throw new ApiError(404, (t) => t.sourceNotFound);
      }
      return link(reply, subscriptionId, body.source_id);
    }

    if (!body.input) {
      throw new ApiError(400, (t) => t.sourceInputRequired);
    }

    // Check the format before calling Telegram: a private link is not worth resolving.
    let username: string;
    try {
      username = parseSourceInput(body.input).username;
    } catch (error) {
      if (error instanceof UnsupportedSourceError) {
        return reply.code(400).send({ error: renderError(error.stored, request.locale) });
      }
      throw error;
    }

    // The channel is already known from another subscription: reuse the record,
    // or Telegram would be polled twice per tick.
    const known = findSourceByUsername(username);
    if (known) return link(reply, subscriptionId, known.id);

    const info = getDb()
      .prepare('INSERT INTO sources (input, username, created_at) VALUES (?, ?, ?)')
      .run(body.input, username, nowSec());

    const sourceId = Number(info.lastInsertRowid);
    // The first poll of a new source reads recent history; no backfill is needed.
    const bindingId = linkSource(subscriptionId, sourceId, { backfill: false });

    const source = getSource(sourceId);
    if (!source) throw new ApiError(500, (t) => t.sourceNotCreated);

    const outcome = await resolveSource(source);
    announceStatus(sourceId, outcome.status);

    reply.code(201);
    return getBoundSource(bindingId);
  });

  app.post<{ Params: { id: string } }>('/api/sources/:id/resolve', async (request) => {
    const sourceId = Number(request.params.id);
    if (!userCanUseSource(currentUser(request).id, sourceId)) {
      throw new ApiError(404, (t) => t.sourceNotFound);
    }
    const source = getSource(sourceId);
    if (!source) throw new ApiError(404, (t) => t.sourceNotFound);

    const outcome = await resolveSource(source);
    announceStatus(source.id, outcome.status);
    return getSource(source.id);
  });

  /** Settings of the link, not of the source: each subscription has its own. */
  app.patch<{ Params: { bindingId: string } }>('/api/bindings/:bindingId', async (request) => {
    const bindingId = Number(request.params.bindingId);
    ownedBinding(bindingId, currentUser(request).id);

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
  });

  /**
   * Removes a source from a subscription. Other subscriptions keep it: only the
   * link, its matches and its local keywords are deleted.
   */
  app.delete<{ Params: { bindingId: string } }>(
    '/api/bindings/:bindingId',
    async (request, reply) => {
      const bindingId = Number(request.params.bindingId);
      ownedBinding(bindingId, currentUser(request).id);
      unlinkSource(bindingId);
      reply.code(204);
    },
  );

  app.post<{ Params: { bindingId: string } }>(
    '/api/bindings/:bindingId/test',
    async (request, reply) => {
      const binding = ownedBinding(Number(request.params.bindingId), currentUser(request).id);
      if (binding.status !== 'ok') {
        if (!binding.last_error) throw new ApiError(409, (t) => t.sourceNotReady);
        return reply.code(409).send({ error: renderError(binding.last_error, request.locale) });
      }

      const source = getSource(binding.source_id);
      if (!source) throw new ApiError(404, (t) => t.sourceNotFound);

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

  /** An immediate check, without waiting for the schedule. */
  app.post<{ Params: { id: string } }>('/api/sources/:id/check-now', async (request, reply) => {
    const sourceId = Number(request.params.id);
    if (!userCanUseSource(currentUser(request).id, sourceId)) {
      throw new ApiError(404, (t) => t.sourceNotFound);
    }
    const source = getSource(sourceId);
    if (!source) throw new ApiError(404, (t) => t.sourceNotFound);
    getDb().prepare('UPDATE sources SET next_check_at = 0 WHERE id = ?').run(source.id);
    reply.code(202);
    return { queued: true };
  });
}

/** Tells those who have the source, and nobody else, that its status changed. */
function announceStatus(sourceId: number, status: string): void {
  for (const userId of sourceAudience(sourceId)) {
    publish({ type: 'source-status', sourceId, status }, userId);
  }
}

/**
 * Adds an already known source to a subscription.
 *
 * The new subscription needs recent history: the source’s shared cursor has moved
 * on, so without a one-off catch-up it would stay empty until the next post.
 */
function link(reply: FastifyReply, subscriptionId: number, sourceId: number) {
  const already = getDb()
    .prepare('SELECT id FROM subscription_sources WHERE subscription_id = ? AND source_id = ?')
    .get(subscriptionId, sourceId);

  const bindingId = linkSource(subscriptionId, sourceId, { backfill: true });
  reply.code(already ? 200 : 201);
  return getBoundSource(bindingId);
}
