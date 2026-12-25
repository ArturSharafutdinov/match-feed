import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  addKeyword,
  addKeywordsBulk,
  deleteKeyword,
  getKeyword,
  hasKeyword,
  listKeywords,
  MAX_TERM_LENGTH,
} from '../db/keywords.js';
import { findBinding } from '../db/sources.js';
import { getAccess } from '../db/members.js';
import { currentUser } from '../auth/plugin.js';
import { ownedSubscription, readableSubscription } from '../auth/access.js';
import { ApiError } from '../i18n/api.js';
import { normalizeTerm } from '../matching/normalize.js';

const createBody = z.object({
  term: z.string().trim().min(1).max(MAX_TERM_LENGTH),
  kind: z.enum(['include', 'require', 'exclude']),
  /** null or absent: a keyword for the whole subscription. */
  source_id: z.number().int().positive().nullable().optional(),
});

/** Most keywords per request: enough for a curated list, not for a dictionary dump. */
const BULK_LIMIT = 300;

const bulkBody = z.object({
  require: z.array(z.string().max(1000)).default([]),
  include: z.array(z.string().max(1000)).default([]),
  exclude: z.array(z.string().max(1000)).default([]),
});

export async function keywordRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Params: { id: string } }>('/api/subscriptions/:id/keywords', async (request) => {
    const subscriptionId = Number(request.params.id);
    readableSubscription(subscriptionId, currentUser(request).id);
    return listKeywords(subscriptionId);
  });

  app.post<{ Params: { id: string } }>(
    '/api/subscriptions/:id/keywords',
    async (request, reply) => {
      const subscriptionId = Number(request.params.id);
      ownedSubscription(subscriptionId, currentUser(request).id);

      const body = createBody.parse(request.body);

      // A term with nothing left after normalisation would never match.
      if (!normalizeTerm(body.term)) {
        throw new ApiError(400, (t) => t.keywordPunctuationOnly);
      }

      const sourceId = body.source_id ?? null;
      // Sources are shared between users, so what is checked is not who owns the
      // source but that it is added to this subscription.
      if (sourceId !== null && !findBinding(subscriptionId, sourceId)) {
        throw new ApiError(400, (t) => t.sourceNotLinked);
      }

      if (hasKeyword(subscriptionId, sourceId, body.kind, body.term)) {
        throw new ApiError(409, (t) => t.keywordExists);
      }

      reply.code(201);
      return addKeyword(subscriptionId, sourceId, body.kind, body.term);
    },
  );

  app.post<{ Params: { id: string } }>('/api/subscriptions/:id/keywords/bulk', async (request) => {
    const subscriptionId = Number(request.params.id);
    ownedSubscription(subscriptionId, currentUser(request).id);

    const lists = bulkBody.parse(request.body);
    const total = lists.require.length + lists.include.length + lists.exclude.length;
    if (total > BULK_LIMIT) {
      throw new ApiError(400, (t) => t.tooManyKeywords(BULK_LIMIT));
    }

    return addKeywordsBulk(subscriptionId, lists);
  });

  app.delete<{ Params: { keywordId: string } }>(
    '/api/keywords/:keywordId',
    async (request, reply) => {
      const keywordId = Number(request.params.keywordId);
      const user = currentUser(request);

      const keyword = getKeyword(keywordId);
      const access = keyword ? getAccess(keyword.subscription_id, user.id) : undefined;

      if (access?.role === 'member') {
        throw new ApiError(403, (t) => t.readOnly);
      }

      // Deleting someone else’s keyword “succeeds” and does nothing.
      if (access) deleteKeyword(keywordId);
      reply.code(204);
    },
  );
}
