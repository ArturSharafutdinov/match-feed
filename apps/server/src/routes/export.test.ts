import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import http from 'node:http';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { getDb } from '../db/index.js';
import { insertMatch } from '../db/matches.js';
import { nowSec } from '../db/types.js';
import { createSession, SESSION_COOKIE } from '../auth/session.js';
import { textHash } from '../matching/rules.js';

const OWNER = 1;
const STRANGER = 2;

let app: FastifyInstance;
const cookies: Record<number, string> = {};

const as =
  (userId: number) =>
  (options: {
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    url: string;
    payload?: Record<string, unknown>;
  }) =>
    app.inject({ ...options, headers: { cookie: `${SESSION_COOKIE}=${cookies[userId]}` } });

const withToken =
  (token: string) =>
  (options: { method: 'GET' | 'POST'; url: string; payload?: Record<string, unknown> }) =>
    app.inject({ ...options, headers: { authorization: `Bearer ${token}` } });

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});
afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  const db = getDb();
  db.exec(
    `DELETE FROM consumers; DELETE FROM matches; DELETE FROM keywords; DELETE FROM subscription_sources;
     DELETE FROM sources; DELETE FROM subscriptions; DELETE FROM sessions; DELETE FROM users;`,
  );
  for (const id of [OWNER, STRANGER]) {
    db.prepare(
      'INSERT INTO users (id, telegram_user_id, telegram_chat_id, display_name, created_at) VALUES (?, ?, ?, ?, 0)',
    ).run(id, `tg${id}`, `chat${id}`, `user${id}`);
    cookies[id] = createSession(id);
  }
});

async function createSubscription(name = 'Jobs'): Promise<number> {
  return (await as(OWNER)({ method: 'POST', url: '/api/subscriptions', payload: { name } })).json()
    .id as number;
}

function seedSource(subscriptionId: number, username = 'jobs', status = 'ok'): number {
  const db = getDb();
  const sourceId = Number(
    db
      .prepare(
        `INSERT INTO sources (input, username, tg_peer_id, access_hash, title, kind, status, created_at)
         VALUES (?, ?, '1', '1', ?, 'channel', ?, 0)`,
      )
      .run(`t.me/${username}`, username, `Channel ${username}`, status).lastInsertRowid,
  );
  db.prepare(
    'INSERT INTO subscription_sources (subscription_id, source_id, created_at) VALUES (?, ?, 0)',
  ).run(subscriptionId, sourceId);
  return sourceId;
}

let counter = 0;
function addMatch(
  subscriptionId: number,
  sourceId: number,
  extra: { dupOf?: number | null; text?: string; origin?: 'live' | 'backfill' } = {},
): number {
  counter++;
  const text = extra.text ?? `vacancy ${counter}`;
  const id = insertMatch({
    subscriptionId,
    sourceId,
    tgMessageId: counter,
    text,
    textHash: textHash(`${text} ${counter}`),
    messageDate: 1_700_000_000 + counter,
    link: `https://t.me/jobs/${counter}`,
    matchedTerms: [],
    senderTitle: null,
    hasMedia: false,
    dupOfMatchId: extra.dupOf ?? null,
    origin: extra.origin,
  });
  if (id === null) throw new Error('match not inserted');
  return id;
}

async function createConsumer(subscriptionId: number, name = 'jobs-parser') {
  const response = await as(OWNER)({
    method: 'POST',
    url: `/api/subscriptions/${subscriptionId}/consumers`,
    payload: { name },
  });
  expect(response.statusCode).toBe(201);
  return response.json() as { token: string; consumer: { id: number } };
}

describe('consumer tokens', () => {
  it('shows a token once and keeps only its hash in the database', async () => {
    const id = await createSubscription();
    const { token, consumer } = await createConsumer(id);

    expect(token).toMatch(/^mf_[A-Za-z0-9_-]{43}$/);

    const stored = getDb()
      .prepare('SELECT token_hash FROM consumers WHERE id = ?')
      .get(consumer.id) as {
      token_hash: string;
    };
    expect(stored.token_hash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(JSON.stringify(stored)).not.toContain(token);

    const listed = (
      await as(OWNER)({ method: 'GET', url: `/api/subscriptions/${id}/consumers` })
    ).json();
    expect(JSON.stringify(listed)).not.toContain(token);
    expect(JSON.stringify(listed)).not.toContain('token_hash');
    expect(listed.consumers).toHaveLength(1);
  });

  it('lets only the owner of the subscription manage consumers', async () => {
    const id = await createSubscription();
    const { consumer } = await createConsumer(id);

    for (const request of [
      { method: 'GET' as const, url: `/api/subscriptions/${id}/consumers` },
      {
        method: 'POST' as const,
        url: `/api/subscriptions/${id}/consumers`,
        payload: { name: 'x' },
      },
      { method: 'POST' as const, url: `/api/consumers/${consumer.id}/revoke` },
      { method: 'DELETE' as const, url: `/api/consumers/${consumer.id}` },
      { method: 'POST' as const, url: `/api/subscriptions/${id}/backfill` },
    ]) {
      expect((await as(STRANGER)(request)).statusCode).toBe(404);
    }
    const count = getDb().prepare('SELECT COUNT(*) c FROM consumers').get() as { c: number };
    expect(count.c).toBe(1);
  });

  it('answers “revoked” for a revoked token and treats a deleted one as unknown', async () => {
    const id = await createSubscription();
    const { token, consumer } = await createConsumer(id);
    const call = withToken(token);

    expect((await call({ method: 'GET', url: '/api/export/v1/status' })).statusCode).toBe(200);

    expect(
      (await as(OWNER)({ method: 'POST', url: `/api/consumers/${consumer.id}/revoke` })).statusCode,
    ).toBe(204);
    const revoked = await call({ method: 'GET', url: '/api/export/v1/status' });
    expect(revoked.statusCode).toBe(403);
    expect(revoked.json().code).toBe('revoked');

    expect(
      (await as(OWNER)({ method: 'DELETE', url: `/api/consumers/${consumer.id}` })).statusCode,
    ).toBe(204);
    const gone = await call({ method: 'GET', url: '/api/export/v1/status' });
    expect(gone.statusCode).toBe(401);
  });

  it('closes the token when the subscription is deleted', async () => {
    const id = await createSubscription();
    const { token } = await createConsumer(id);
    await as(OWNER)({ method: 'DELETE', url: `/api/subscriptions/${id}` });

    const response = await withToken(token)({ method: 'GET', url: '/api/export/v1/status' });
    expect(response.statusCode).toBe(401);
  });
});

describe('export authorisation', () => {
  it('answers 401 without a token, with a wrong one and with a session cookie', async () => {
    const id = await createSubscription();
    await createConsumer(id);

    const none = await app.inject({ method: 'GET', url: '/api/export/v1/posts' });
    expect(none.statusCode).toBe(401);
    expect(none.json().code).toBe('unauthorized');

    const wrong = await withToken('mf_wrong')({ method: 'GET', url: '/api/export/v1/posts' });
    expect(wrong.statusCode).toBe(401);

    const session = await as(OWNER)({ method: 'GET', url: '/api/export/v1/posts' });
    expect(session.statusCode).toBe(401);
  });

  it('does not open the rest of the API with a token', async () => {
    const id = await createSubscription();
    const { token } = await createConsumer(id);

    const response = await withToken(token)({ method: 'GET', url: '/api/subscriptions' });
    expect(response.statusCode).toBe(401);
  });

  it('records the call in last_seen_at', async () => {
    const id = await createSubscription();
    const { token, consumer } = await createConsumer(id);
    await withToken(token)({ method: 'GET', url: '/api/export/v1/posts' });

    const row = getDb()
      .prepare('SELECT last_seen_at FROM consumers WHERE id = ?')
      .get(consumer.id) as {
      last_seen_at: number | null;
    };
    expect(row.last_seen_at).not.toBeNull();
  });

  it('answers 429 with Retry-After past the limit', async () => {
    const id = await createSubscription();
    const { token } = await createConsumer(id);
    const call = withToken(token);

    let last = await call({ method: 'GET', url: '/api/export/v1/status' });
    for (let i = 0; i < 300; i++)
      last = await call({ method: 'GET', url: '/api/export/v1/status' });

    expect(last.statusCode).toBe(429);
    expect(last.json().code).toBe('rate_limited');
    expect(Number(last.headers['retry-after'])).toBeGreaterThan(0);
  });
});

/** A request sent as is: `fetch` and `inject` collapse `..`, and the raw path is what is tested. */
function rawGet(port: number, path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, path, method: 'GET' }, (response) => {
      response.resume();
      response.on('end', () => resolve(response.statusCode ?? 0));
    });
    request.on('error', reject);
    request.end();
  });
}

describe('the export prefix does not open the rest of the API', () => {
  it('does not skip the session check through .. or %2e%2e', async () => {
    await app.listen({ port: 0, host: '127.0.0.1' });
    const port = (app.server.address() as { port: number }).port;

    for (const path of [
      '/api/export/v1/../subscriptions',
      '/api/export/v1/%2e%2e/subscriptions',
      '/api/export/v1/..%2fsubscriptions',
      '/api/export/v1/status/../../subscriptions',
      '/api/export/v1/./../subscriptions',
    ]) {
      // Neither 200 nor 500: a protected handler must be unreachable without a session.
      expect([401, 404], path).toContain(await rawGet(port, path));
    }
  });
});

describe('GET /posts', () => {
  it('returns the posts of its subscription by ascending id in the documented shape', async () => {
    const id = await createSubscription();
    const other = await createSubscription('Other');
    const sourceId = seedSource(id);
    const otherSource = seedSource(other, 'other');
    const first = addMatch(id, sourceId, { text: 'Hiring backend' });
    addMatch(other, otherSource);
    const second = addMatch(id, sourceId, { origin: 'backfill' });

    const { token } = await createConsumer(id);
    const response = await withToken(token)({ method: 'GET', url: '/api/export/v1/posts' });
    const body = response.json();

    expect(response.statusCode).toBe(200);
    expect(body.items.map((item: { id: number }) => item.id)).toEqual([first, second]);
    expect(body.has_more).toBe(false);
    expect(body.gap).toBe(false);
    expect(body.next_cursor).toBe(second);

    expect(body.items[0]).toMatchObject({
      id: first,
      origin: 'live',
      source: { id: sourceId, username: 'jobs', title: 'Channel jobs', kind: 'channel' },
      text: 'Hiring backend',
      sender_title: null,
      has_media: false,
      matched_terms: [],
    });
    expect(body.items[0].published_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    expect(body.items[0].ingested_at).toMatch(/Z$/);
    expect(body.items[1].origin).toBe('backfill');
  });

  it('does not return duplicates', async () => {
    const id = await createSubscription();
    const sourceId = seedSource(id);
    const original = addMatch(id, sourceId);
    addMatch(id, sourceId, { dupOf: original });

    const { token } = await createConsumer(id);
    const body = (await withToken(token)({ method: 'GET', url: '/api/export/v1/posts' })).json();

    expect(body.items.map((item: { id: number }) => item.id)).toEqual([original]);
  });

  it('pages through with has_more and next_cursor', async () => {
    const id = await createSubscription();
    const sourceId = seedSource(id);
    const ids = [1, 2, 3, 4, 5].map(() => addMatch(id, sourceId));

    const { token } = await createConsumer(id);
    const call = withToken(token);

    const page1 = (await call({ method: 'GET', url: '/api/export/v1/posts?limit=2' })).json();
    expect(page1.items.map((item: { id: number }) => item.id)).toEqual(ids.slice(0, 2));
    expect(page1.has_more).toBe(true);
    expect(page1.next_cursor).toBe(ids[1]);

    const page2 = (
      await call({ method: 'GET', url: `/api/export/v1/posts?limit=2&after=${page1.next_cursor}` })
    ).json();
    expect(page2.items.map((item: { id: number }) => item.id)).toEqual(ids.slice(2, 4));
    expect(page2.has_more).toBe(true);

    const page3 = (
      await call({ method: 'GET', url: `/api/export/v1/posts?limit=2&after=${page2.next_cursor}` })
    ).json();
    expect(page3.items.map((item: { id: number }) => item.id)).toEqual([ids[4]]);
    expect(page3.has_more).toBe(false);
  });

  it('returns the same cursor for an empty page', async () => {
    const id = await createSubscription();
    const { token } = await createConsumer(id);

    const body = (
      await withToken(token)({ method: 'GET', url: '/api/export/v1/posts?after=42' })
    ).json();

    expect(body).toEqual({ items: [], next_cursor: 42, has_more: false, gap: false });
  });

  it('reads from the acknowledged cursor without after, and from the start with after=0', async () => {
    const id = await createSubscription();
    const sourceId = seedSource(id);
    const [a, b, c] = [addMatch(id, sourceId), addMatch(id, sourceId), addMatch(id, sourceId)];

    const { token } = await createConsumer(id);
    const call = withToken(token);
    await call({ method: 'POST', url: '/api/export/v1/ack', payload: { cursor: b } });

    const resumed = (await call({ method: 'GET', url: '/api/export/v1/posts' })).json();
    expect(resumed.items.map((item: { id: number }) => item.id)).toEqual([c]);

    const replay = (await call({ method: 'GET', url: '/api/export/v1/posts?after=0' })).json();
    expect(replay.items.map((item: { id: number }) => item.id)).toEqual([a, b, c]);
  });

  it('does not move the cursor on reading', async () => {
    const id = await createSubscription();
    addMatch(id, seedSource(id));
    const { token, consumer } = await createConsumer(id);

    await withToken(token)({ method: 'GET', url: '/api/export/v1/posts' });

    const row = getDb().prepare('SELECT cursor FROM consumers WHERE id = ?').get(consumer.id) as {
      cursor: number;
    };
    expect(row.cursor).toBe(0);
  });

  it('answers 400 bad_request to invalid parameters', async () => {
    const id = await createSubscription();
    const { token } = await createConsumer(id);
    const call = withToken(token);

    for (const query of [
      'limit=0',
      'limit=501',
      'limit=abc',
      'after=-1',
      'after=abc',
      'limit=1.5',
    ]) {
      const response = await call({ method: 'GET', url: `/api/export/v1/posts?${query}` });
      expect(response.statusCode, query).toBe(400);
      expect(response.json().code, query).toBe('bad_request');
    }
    expect((await call({ method: 'GET', url: '/api/export/v1/posts?limit=500' })).statusCode).toBe(
      200,
    );
  });

  it('reports a gap when the requested place is below what was purged', async () => {
    const id = await createSubscription();
    getDb().prepare('UPDATE subscriptions SET purged_through_id = 10 WHERE id = ?').run(id);
    const { token } = await createConsumer(id);
    const call = withToken(token);

    expect((await call({ method: 'GET', url: '/api/export/v1/posts?after=0' })).json().gap).toBe(
      true,
    );
    expect((await call({ method: 'GET', url: '/api/export/v1/posts?after=9' })).json().gap).toBe(
      true,
    );
    expect((await call({ method: 'GET', url: '/api/export/v1/posts?after=10' })).json().gap).toBe(
      false,
    );
  });
});

describe('POST /ack', () => {
  it('moves the cursor forward and never back', async () => {
    const id = await createSubscription();
    const sourceId = seedSource(id);
    const [a, b] = [addMatch(id, sourceId), addMatch(id, sourceId)];
    const { token } = await createConsumer(id);
    const call = withToken(token);

    expect(
      (await call({ method: 'POST', url: '/api/export/v1/ack', payload: { cursor: b } })).json(),
    ).toEqual({
      cursor: b,
    });
    // A late acknowledgement of an earlier post is not an error and rolls nothing back.
    const late = await call({ method: 'POST', url: '/api/export/v1/ack', payload: { cursor: a } });
    expect(late.statusCode).toBe(200);
    expect(late.json()).toEqual({ cursor: b });
  });

  it('answers 400 cursor_ahead to a cursor past the last id', async () => {
    const id = await createSubscription();
    const last = addMatch(id, seedSource(id));
    const { token, consumer } = await createConsumer(id);

    const response = await withToken(token)({
      method: 'POST',
      url: '/api/export/v1/ack',
      payload: { cursor: last + 1 },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().code).toBe('cursor_ahead');
    const row = getDb().prepare('SELECT cursor FROM consumers WHERE id = ?').get(consumer.id) as {
      cursor: number;
    };
    expect(row.cursor).toBe(0);
  });

  it('answers 400 bad_request to a bad body', async () => {
    const id = await createSubscription();
    const { token } = await createConsumer(id);
    const call = withToken(token);

    for (const payload of [{}, { cursor: 'x' }, { cursor: -1 }, { cursor: 1.5 }]) {
      const response = await call({ method: 'POST', url: '/api/export/v1/ack', payload });
      expect(response.statusCode, JSON.stringify(payload)).toBe(400);
      expect(response.json().code).toBe('bad_request');
    }
  });

  it('keeps a separate cursor for every consumer', async () => {
    const id = await createSubscription();
    const last = addMatch(id, seedSource(id));
    const first = await createConsumer(id, 'first');
    const second = await createConsumer(id, 'second');

    await withToken(first.token)({
      method: 'POST',
      url: '/api/export/v1/ack',
      payload: { cursor: last },
    });

    const status = (
      await withToken(second.token)({ method: 'GET', url: '/api/export/v1/status' })
    ).json();
    expect(status.cursor).toBe(0);
    expect(status.lag).toBe(1);
  });
});

describe('GET /status', () => {
  it('shows the cursor, the lag and the sources', async () => {
    const id = await createSubscription();
    const sourceId = seedSource(id);
    const [a] = [addMatch(id, sourceId), addMatch(id, sourceId)];
    addMatch(id, sourceId, { dupOf: a });
    const { token } = await createConsumer(id);
    const call = withToken(token);
    await call({ method: 'POST', url: '/api/export/v1/ack', payload: { cursor: a } });

    const status = (await call({ method: 'GET', url: '/api/export/v1/status' })).json();

    expect(status.consumer.name).toBe('jobs-parser');
    expect(status.subscription).toEqual({ id, name: 'Jobs', enabled: true });
    expect(status.cursor).toBe(a);
    // A duplicate is not counted: it is not delivered.
    expect(status.lag).toBe(1);
    expect(status.latest_id).toBeGreaterThan(a);
    expect(status.purged_through_id).toBe(0);
    expect(status.sources).toHaveLength(1);
    expect(status.sources[0]).toMatchObject({
      id: sourceId,
      username: 'jobs',
      status: 'ok',
      backfill: { state: 'none', days: 0, loaded: 0, reached: null },
    });
    expect(status.backfill_complete).toBe(true);
  });

  it('is not complete while a source is pending or running', async () => {
    const id = await createSubscription();
    const sourceId = seedSource(id);
    getDb().prepare('UPDATE subscriptions SET backfill_days = 30 WHERE id = ?').run(id);
    getDb()
      .prepare("UPDATE subscription_sources SET backfill_state = 'running' WHERE source_id = ?")
      .run(sourceId);
    const { token } = await createConsumer(id);

    const status = (await withToken(token)({ method: 'GET', url: '/api/export/v1/status' })).json();
    expect(status.backfill_complete).toBe(false);
    expect(status.sources[0].backfill.state).toBe('running');
    expect(status.sources[0].backfill.days).toBe(30);
  });

  it('does not wait for a closed or failing source', async () => {
    const id = await createSubscription();
    getDb().prepare('UPDATE subscriptions SET backfill_days = 30 WHERE id = ?').run(id);
    const closed = seedSource(id, 'closed', 'needs_join');
    const broken = seedSource(id, 'broken', 'error');
    getDb()
      .prepare(
        "UPDATE subscription_sources SET backfill_state = 'pending' WHERE source_id IN (?, ?)",
      )
      .run(closed, broken);
    const { token } = await createConsumer(id);

    const status = (await withToken(token)({ method: 'GET', url: '/api/export/v1/status' })).json();
    expect(status.backfill_complete).toBe(true);
  });

  it('reports a failed backfill with its error text', async () => {
    const id = await createSubscription();
    const sourceId = seedSource(id);
    getDb()
      .prepare(
        "UPDATE subscription_sources SET backfill_state = 'failed', backfill_error = 'no access' WHERE source_id = ?",
      )
      .run(sourceId);
    const { token } = await createConsumer(id);

    const status = (await withToken(token)({ method: 'GET', url: '/api/export/v1/status' })).json();
    expect(status.sources[0].backfill).toMatchObject({ state: 'failed', error: 'no access' });
  });
});

describe('history backfill: queueing', () => {
  const states = (subscriptionId: number) =>
    (
      getDb()
        .prepare(
          'SELECT backfill_state s, backfill_pending p FROM subscription_sources WHERE subscription_id = ?',
        )
        .all(subscriptionId) as { s: string; p: number }[]
    ).map((row) => `${row.s}/${row.p}`);

  it('queues a backfill when the first consumer is created and a depth is set', async () => {
    const id = await createSubscription();
    seedSource(id);
    getDb().prepare('UPDATE subscriptions SET backfill_days = 30 WHERE id = ?').run(id);
    expect(states(id)).toEqual(['none/0']);

    await createConsumer(id);

    expect(states(id)).toEqual(['pending/0']);
  });

  it('queues nothing when the depth is not set', async () => {
    const id = await createSubscription();
    seedSource(id);

    await createConsumer(id);

    expect(states(id)).toEqual(['none/0']);
  });

  it('queues failed sources again but not loaded ones', async () => {
    const id = await createSubscription();
    const done = seedSource(id, 'done');
    const failed = seedSource(id, 'failed');
    getDb().prepare('UPDATE subscriptions SET backfill_days = 30 WHERE id = ?').run(id);
    getDb()
      .prepare("UPDATE subscription_sources SET backfill_state = 'done' WHERE source_id = ?")
      .run(done);
    getDb()
      .prepare("UPDATE subscription_sources SET backfill_state = 'failed' WHERE source_id = ?")
      .run(failed);

    await createConsumer(id);

    expect(states(id).sort()).toEqual(['done/0', 'pending/0']);
  });

  it('queues when the depth is set after a consumer, not without one', async () => {
    const withConsumer = await createSubscription('With consumer');
    seedSource(withConsumer, 'a');
    await createConsumer(withConsumer);
    const without = await createSubscription('Without');
    seedSource(without, 'b');

    await as(OWNER)({
      method: 'PATCH',
      url: `/api/subscriptions/${withConsumer}`,
      payload: { backfill_days: 30 },
    });
    await as(OWNER)({
      method: 'PATCH',
      url: `/api/subscriptions/${without}`,
      payload: { backfill_days: 30 },
    });

    expect(states(withConsumer)).toEqual(['pending/0']);
    expect(states(without)).toEqual(['none/0']);
  });

  it('accepts a depth from 0 to 90 only', async () => {
    const id = await createSubscription();

    for (const value of [-1, 91, 1.5]) {
      const response = await as(OWNER)({
        method: 'PATCH',
        url: `/api/subscriptions/${id}`,
        payload: { backfill_days: value },
      });
      expect(response.statusCode, String(value)).toBe(400);
    }
    const ok = await as(OWNER)({
      method: 'PATCH',
      url: `/api/subscriptions/${id}`,
      payload: { backfill_days: 90 },
    });
    expect(ok.json().backfill_days).toBe(90);
  });

  /** A source already in another subscription of the owner, which can be added by id. */
  function knownSource(): number {
    const other = Number(
      getDb()
        .prepare("INSERT INTO subscriptions (user_id, name, created_at) VALUES (?, 'Other', 0)")
        .run(OWNER).lastInsertRowid,
    );
    return seedSource(other, 'known');
  }

  it('gives a source added later a backfill instead of a one-off catch-up', async () => {
    const id = await createSubscription();
    getDb().prepare('UPDATE subscriptions SET backfill_days = 30 WHERE id = ?').run(id);
    const known = knownSource();

    await as(OWNER)({
      method: 'POST',
      url: `/api/subscriptions/${id}/sources`,
      payload: { source_id: known },
    });

    expect(states(id)).toEqual(['pending/0']);
  });

  it('still gives a one-off catch-up when the depth is not set', async () => {
    const id = await createSubscription();
    const known = knownSource();

    await as(OWNER)({
      method: 'POST',
      url: `/api/subscriptions/${id}/sources`,
      payload: { source_id: known },
    });

    expect(states(id)).toEqual(['none/1']);
  });

  it('queues only the ones not started or failed on a retry', async () => {
    const id = await createSubscription();
    const a = seedSource(id, 'a');
    seedSource(id, 'b');
    getDb().prepare('UPDATE subscriptions SET backfill_days = 7 WHERE id = ?').run(id);
    getDb()
      .prepare(
        "UPDATE subscription_sources SET backfill_state = 'failed', backfill_error = 'x' WHERE source_id = ?",
      )
      .run(a);

    const response = await as(OWNER)({ method: 'POST', url: `/api/subscriptions/${id}/backfill` });

    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ queued: 2 });
    expect(states(id)).toEqual(['pending/0', 'pending/0']);
    const error = getDb()
      .prepare('SELECT backfill_error e FROM subscription_sources WHERE source_id = ?')
      .get(a) as { e: string | null };
    expect(error.e).toBeNull();
  });
});

describe('list of consumers', () => {
  it('shows the lag, the activity and the backfill summary', async () => {
    const id = await createSubscription();
    const sourceId = seedSource(id);
    addMatch(id, sourceId);
    addMatch(id, sourceId);
    const { consumer } = await createConsumer(id);
    getDb()
      .prepare("UPDATE subscription_sources SET backfill_state = 'done' WHERE source_id = ?")
      .run(sourceId);

    const body = (
      await as(OWNER)({ method: 'GET', url: `/api/subscriptions/${id}/consumers` })
    ).json();

    expect(body.consumers[0]).toMatchObject({
      id: consumer.id,
      name: 'jobs-parser',
      lag: 2,
      active: true,
    });
    expect(body.backfill).toEqual({ total: 1, done: 1, active: 0, failed: 0 });
    expect(nowSec() - body.consumers[0].created_at).toBeLessThan(5);
  });
});

describe('after posts are deleted', () => {
  async function setup() {
    const id = await createSubscription();
    const kept = seedSource(id, 'kept');
    const removed = seedSource(id, 'removed');
    const { token } = await createConsumer(id);
    const binding = getDb()
      .prepare('SELECT id FROM subscription_sources WHERE source_id = ?')
      .get(removed) as { id: number };
    const removeSource = () => as(OWNER)({ method: 'DELETE', url: `/api/bindings/${binding.id}` });
    const call = withToken(token);
    const ack = (cursor: number) =>
      call({ method: 'POST', url: '/api/export/v1/ack', payload: { cursor } });
    return { id, kept, removed, call, ack, removeSource };
  }

  it('accepts a repeated acknowledgement once the newest posts are gone', async () => {
    const { id, kept, ack } = await setup();
    const newest = addMatch(id, kept);
    expect((await ack(newest)).statusCode).toBe(200);

    getDb().prepare('DELETE FROM matches').run();

    expect((await ack(newest)).json()).toEqual({ cursor: newest });
  });

  it('accepts an acknowledgement of posts removed with their source', async () => {
    const { id, kept, removed, ack, removeSource } = await setup();
    addMatch(id, kept);
    const delivered = addMatch(id, removed);

    await removeSource();

    expect((await ack(delivered)).json()).toEqual({ cursor: delivered });
  });

  it('reports a gap to a consumer that had not read the removed posts', async () => {
    const { id, removed, call, removeSource } = await setup();
    addMatch(id, removed);

    await removeSource();

    expect((await call({ method: 'GET', url: '/api/export/v1/posts?after=0' })).json().gap).toBe(
      true,
    );
  });
});
