import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { listKeywords } from '../db/subscriptions.js';
import { getAccess } from '../db/members.js';
import { currentUser } from '../auth/plugin.js';
import { ownedSubscription, readableSubscription } from '../auth/access.js';
import { ApiError } from '../i18n/api.js';
import { nowSec, type KeywordRow } from '../db/types.js';
import { normalizeTerm } from '../matching/normalize.js';

const createBody = z.object({
  term: z.string().trim().min(1).max(100),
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

type BulkKind = keyof z.infer<typeof bulkBody>;

type SkipReason = 'duplicate' | 'too_long' | 'only_punctuation';

const BULK_KINDS: BulkKind[] = ['require', 'include', 'exclude'];

/**
 * Adds shared keywords of a subscription in one transaction. A bad keyword does
 * not fail the batch: it is listed in `skipped` with a reason. Duplicates are
 * compared in normalised form (“Vue.js” and “vue js” are one keyword to the
 * matcher), within the same kind among shared keywords.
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
      if (sourceId !== null) {
        // Sources are shared between users, so what is checked is not who owns
        // the source but that it is added to this subscription.
        const bound = getDb()
          .prepare(
            'SELECT id FROM subscription_sources WHERE subscription_id = ? AND source_id = ?',
          )
          .get(subscriptionId, sourceId);
        if (!bound) {
          throw new ApiError(400, (t) => t.sourceNotLinked);
        }
      }

      const duplicate = getDb()
        .prepare(
          `SELECT id FROM keywords
          WHERE subscription_id = ? AND kind = ? AND term = ?
            AND source_id IS ?`,
        )
        .get(subscriptionId, body.kind, body.term, sourceId);
      if (duplicate) throw new ApiError(409, (t) => t.keywordExists);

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

      const keyword = getDb()
        .prepare('SELECT subscription_id FROM keywords WHERE id = ?')
        .get(keywordId) as { subscription_id: number } | undefined;
      const access = keyword ? getAccess(keyword.subscription_id, user.id) : undefined;

      if (access?.role === 'member') {
        throw new ApiError(403, (t) => t.readOnly);
      }

      // Deleting someone else’s keyword “succeeds” and does nothing.
      if (access) getDb().prepare('DELETE FROM keywords WHERE id = ?').run(keywordId);
      reply.code(204);
    },
  );
}
