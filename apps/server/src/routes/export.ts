import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { getSubscription } from '../db/subscriptions.js';
import {
  advanceCursor,
  findConsumerByToken,
  lagOf,
  latestMatchId,
  touchConsumer,
} from '../db/consumers.js';
import { nowSec, type ConsumerRow, type MatchRow } from '../db/types.js';
import { renderError } from '../i18n/errors.js';

/**
 * Delivers posts to external consumers. The contract is in docs/consumer-contract.md.
 *
 * There are no sessions or cookies here: a consumer is a service holding a token
 * bound to one subscription. The session check skips this prefix, and the token
 * is checked below, in the hook of this plugin.
 */

declare module 'fastify' {
  interface FastifyRequest {
    consumer?: ConsumerRow;
  }
}

export const EXPORT_PREFIX = '/api/export/v1/';
const BASE = '/api/export/v1';

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
/** Requests per minute per consumer: room for paging through and for frequent polling. */
const RATE_LIMIT = 300;
const RATE_WINDOW_SEC = 60;

const rate = new Map<number, { resetAt: number; count: number }>();

/** Seconds until the window ends if the limit is used up, otherwise null. */
function exceeded(consumerId: number): number | null {
  const now = nowSec();
  const entry = rate.get(consumerId);
  if (!entry || entry.resetAt <= now) {
    rate.set(consumerId, { resetAt: now + RATE_WINDOW_SEC, count: 1 });
    return null;
  }
  entry.count++;
  return entry.count > RATE_LIMIT ? entry.resetAt - now : null;
}

/** An error in the format of the rest of the API (`error`) plus a machine code. */
function fail(reply: FastifyReply, status: number, code: string, message: string) {
  return reply.code(status).send({ error: message, code });
}

function iso(seconds: number | null): string | null {
  if (seconds === null) return null;
  return new Date(seconds * 1000).toISOString().replace('.000Z', 'Z');
}

interface ExportRow extends MatchRow {
  source_username: string | null;
  source_title: string | null;
  source_kind: string | null;
}

function toItem(row: ExportRow) {
  return {
    id: row.id,
    origin: row.origin,
    source: {
      id: row.source_id,
      username: row.source_username,
      title: row.source_title,
      kind: row.source_kind,
    },
    message_id: row.tg_message_id,
    published_at: iso(row.message_date),
    ingested_at: iso(row.created_at),
    text: row.text,
    link: row.link,
    sender_title: row.sender_title,
    has_media: row.has_media === 1,
    matched_terms: JSON.parse(row.matched_terms) as string[],
  };
}

/** A non-negative integer from the query string; undefined if absent, null if invalid. */
function count(raw: string | undefined): number | undefined | null {
  if (raw === undefined) return undefined;
  return /^\d{1,15}$/.test(raw) ? Number(raw) : null;
}

const ackBody = z.object({ cursor: z.number().int().min(0) });

export async function exportRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', async (request, reply) => {
    const header = request.headers.authorization ?? '';
    const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1];
    const consumer = token ? findConsumerByToken(token) : undefined;

    if (!consumer) return fail(reply, 401, 'unauthorized', 'Missing or invalid token');
    if (consumer.revoked_at !== null)
      return fail(reply, 403, 'revoked', 'The token has been revoked');

    const wait = exceeded(consumer.id);
    if (wait !== null) {
      reply.header('Retry-After', String(wait));
      return fail(reply, 429, 'rate_limited', 'Too many requests, slow down');
    }

    request.consumer = consumer;
    touchConsumer(consumer);
  });

  app.get<{ Querystring: { after?: string; limit?: string } }>(
    `${BASE}/posts`,
    async (request, reply) => {
      const consumer = request.consumer as ConsumerRow;

      const after = count(request.query.after);
      const limit = count(request.query.limit);
      if (after === null)
        return fail(reply, 400, 'bad_request', 'after must be an integer, 0 or greater');
      if (limit === null || limit === 0 || (limit ?? 0) > MAX_LIMIT) {
        return fail(reply, 400, 'bad_request', `limit must be an integer from 1 to ${MAX_LIMIT}`);
      }

      const from = after ?? consumer.cursor;
      const size = limit ?? DEFAULT_LIMIT;

      // Fetch one extra row to learn whether there is more without counting everything.
      const rows = getDb()
        .prepare(
          `SELECT m.*, s.username AS source_username, s.title AS source_title, s.kind AS source_kind
             FROM matches m
             JOIN sources s ON s.id = m.source_id
            WHERE m.subscription_id = ? AND m.id > ? AND m.dup_of_match_id IS NULL
            ORDER BY m.id
            LIMIT ?`,
        )
        .all(consumer.subscription_id, from, size + 1) as ExportRow[];

      const page = rows.slice(0, size);
      const subscription = getSubscription(consumer.subscription_id);

      return {
        items: page.map(toItem),
        next_cursor: page[page.length - 1]?.id ?? from,
        has_more: rows.length > size,
        gap: from < (subscription?.purged_through_id ?? 0),
      };
    },
  );

  app.post(`${BASE}/ack`, async (request, reply) => {
    const consumer = request.consumer as ConsumerRow;

    const parsed = ackBody.safeParse(request.body);
    if (!parsed.success) {
      return fail(
        reply,
        400,
        'bad_request',
        'A cursor field is required: an integer, 0 or greater',
      );
    }
    // The newest posts may have been deleted since they were delivered, and an
    // acknowledgement of them is still a fair one.
    const highestIssued = Math.max(
      latestMatchId(consumer.subscription_id),
      getSubscription(consumer.subscription_id)?.purged_through_id ?? 0,
      consumer.cursor,
    );
    if (parsed.data.cursor > highestIssued) {
      return fail(reply, 400, 'cursor_ahead', 'The cursor is past the last id of the subscription');
    }

    return { cursor: advanceCursor(consumer.id, parsed.data.cursor) };
  });

  app.get(`${BASE}/status`, async (request) => {
    const consumer = request.consumer as ConsumerRow;
    const db = getDb();
    const subscription = getSubscription(consumer.subscription_id);
    // The cursor may have moved since the hook read the record.
    const fresh = db
      .prepare('SELECT * FROM consumers WHERE id = ?')
      .get(consumer.id) as ConsumerRow;

    const sources = db
      .prepare(
        `SELECT s.id, s.username, s.title, s.status, s.last_checked_at,
                bind.backfill_state, bind.backfill_loaded, bind.backfill_reached, bind.backfill_error
           FROM subscription_sources bind
           JOIN sources s ON s.id = bind.source_id
          WHERE bind.subscription_id = ? AND bind.enabled = 1
          ORDER BY bind.id`,
      )
      .all(consumer.subscription_id) as Array<{
      id: number;
      username: string | null;
      title: string | null;
      status: string;
      last_checked_at: number | null;
      backfill_state: string;
      backfill_loaded: number;
      backfill_reached: number | null;
      backfill_error: string | null;
    }>;

    // A closed or failing source yields nothing until someone fixes it, so there
    // is no point in waiting for its backfill to finish.
    const complete = sources.every(
      (source) =>
        !['pending', 'running'].includes(source.backfill_state) ||
        ['needs_join', 'error'].includes(source.status),
    );

    return {
      consumer: { id: fresh.id, name: fresh.name },
      subscription: {
        id: subscription?.id ?? consumer.subscription_id,
        name: subscription?.name ?? '',
        enabled: subscription?.enabled === 1,
      },
      cursor: fresh.cursor,
      latest_id: latestMatchId(consumer.subscription_id),
      lag: lagOf(fresh),
      purged_through_id: subscription?.purged_through_id ?? 0,
      backfill_complete: complete,
      sources: sources.map((source) => ({
        id: source.id,
        username: source.username,
        title: source.title,
        status: source.status,
        last_checked_at: iso(source.last_checked_at),
        backfill: {
          state: source.backfill_state,
          days: subscription?.backfill_days ?? 0,
          loaded: source.backfill_loaded,
          reached: iso(source.backfill_reached),
          ...(source.backfill_error ? { error: renderError(source.backfill_error, 'en') } : {}),
        },
      })),
    };
  });
}
