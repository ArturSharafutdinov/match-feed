import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { getDb } from '../db/index.js';
import { createSession, SESSION_COOKIE } from '../auth/session.js';
import { getSubscription } from '../db/subscriptions.js';
import { insertMatch } from '../db/matches.js';
import { dispatchMatch } from '../notify/dispatch.js';
import { pendingMatches } from '../db/delivery.js';
import { runDigestTick } from '../notify/digest.js';
import { subscribe, type FeedEvent } from '../notify/feed.js';

let app: FastifyInstance;
/** Session cookies of two users: the second one is for the isolation checks. */
const cookies: Record<number, string> = {};

/** Only the request fields the tests use. */
interface Inject {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  url: string;
  payload?: Record<string, unknown>;
  headers?: Record<string, string>;
}

/** A request on behalf of a user (the first by default). */
function as(userId: number) {
  return (options: Inject) =>
    app.inject({
      ...options,
      headers: { ...options.headers, cookie: `${SESSION_COOKIE}=${cookies[userId]}` },
    });
}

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
    'DELETE FROM matches; DELETE FROM keywords; DELETE FROM subscription_sources; DELETE FROM sources; DELETE FROM subscriptions; DELETE FROM sessions; DELETE FROM login_codes; DELETE FROM invites; DELETE FROM users; DELETE FROM app_state;',
  );

  for (const [id, telegramId] of [
    [1, '100'],
    [2, '200'],
  ] as const) {
    db.prepare(
      `INSERT INTO users (id, telegram_user_id, telegram_chat_id, display_name, is_admin, created_at)
       VALUES (?, ?, ?, ?, ?, 0)`,
    ).run(id, telegramId, telegramId, `User ${id}`, id === 1 ? 1 : 0);
    cookies[id] = createSession(id);
  }
});

/** A resolved source added to a subscription, without calling Telegram. */
function seedSource(subscriptionId: number, username: string): number {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM sources WHERE username = ?').get(username) as
    { id: number } | undefined;

  const sourceId =
    existing?.id ??
    Number(
      db
        .prepare(
          `INSERT INTO sources (input, username, tg_peer_id, access_hash, title, status, created_at)
           VALUES (?, ?, '1', '1', ?, 'ok', 0)`,
        )
        .run(`t.me/${username}`, username, username).lastInsertRowid,
    );

  db.prepare(
    `INSERT INTO subscription_sources (subscription_id, source_id, created_at) VALUES (?, ?, 0)
     ON CONFLICT (subscription_id, source_id) DO NOTHING`,
  ).run(subscriptionId, sourceId);

  return sourceId;
}

async function createSubscription(name = 'Gaming console'): Promise<number> {
  const response = await as(1)({ method: 'POST', url: '/api/subscriptions', payload: { name } });
  expect(response.statusCode).toBe(201);
  return response.json().id as number;
}

describe('subscriptions', () => {
  it('are created, read and updated', async () => {
    const id = await createSubscription();

    const list = await as(1)({ method: 'GET', url: '/api/subscriptions' });
    expect(list.json()).toHaveLength(1);
    expect(list.json()[0]).toMatchObject({
      name: 'Gaming console',
      unread: 0,
      delivery_mode: 'instant',
    });

    const updated = await as(1)({
      method: 'PATCH',
      url: `/api/subscriptions/${id}`,
      payload: {
        delivery_mode: 'digest',
        digest_interval_min: 30,
        quiet_hours: { from: 23, to: 8 },
      },
    });
    expect(updated.json()).toMatchObject({ delivery_mode: 'digest', digest_interval_min: 30 });
    expect(JSON.parse(updated.json().quiet_hours)).toEqual({ from: 23, to: 8 });
  });

  it('reject an empty name', async () => {
    const response = await as(1)({
      method: 'POST',
      url: '/api/subscriptions',
      payload: { name: '  ' },
    });
    expect(response.statusCode).toBe(400);
  });

  it('do not allow a polling interval under a minute', async () => {
    const id = await createSubscription();
    const response = await as(1)({
      method: 'PATCH',
      url: `/api/subscriptions/${id}`,
      payload: { poll_interval_sec: 5 },
    });
    expect(response.statusCode).toBe(400);
  });
});

describe('leaving silent mode', () => {
  /** A fresh match of the subscription: insert and delivery decision, as in the poller. */
  function arrive(subscriptionId: number, sourceId: number, messageId: number): void {
    const id = insertMatch({
      subscriptionId: subscriptionId,
      sourceId,
      tgMessageId: messageId,
      text: `объявление ${messageId}`,
      textHash: `hash-${messageId}`,
      messageDate: 0,
      link: `https://t.me/x/${messageId}`,
      matchedTerms: [],
      senderTitle: null,
      hasMedia: false,
      dupOfMatchId: null,
    });
    const match = getDb().prepare('SELECT * FROM matches WHERE id = ?').get(id) as Parameters<
      typeof dispatchMatch
    >[1];
    dispatchMatch(getSubscription(subscriptionId)!, match);
  }

  const setMode = (subscriptionId: number, delivery_mode: string) =>
    as(1)({
      method: 'PATCH',
      url: `/api/subscriptions/${subscriptionId}`,
      payload: { delivery_mode },
    });

  it.each(['instant', 'digest'])(
    'does not send to Telegram what piled up before and during silence, after returning to %s',
    async (mode) => {
      const subscriptionId = await createSubscription();
      const sourceId = seedSource(subscriptionId, 'alpha');

      // Two matches pile up for a digest and have not reached Telegram yet.
      await setMode(subscriptionId, 'digest');
      arrive(subscriptionId, sourceId, 1);
      arrive(subscriptionId, sourceId, 2);
      expect(pendingMatches(subscriptionId)).toHaveLength(2);

      // Delivery is turned off, one more ad arrives in silence.
      await setMode(subscriptionId, 'silent');
      arrive(subscriptionId, sourceId, 3);

      // Delivery is turned on: the old ones are skipped but stay in the feed.
      await setMode(subscriptionId, mode);
      expect(pendingMatches(subscriptionId)).toHaveLength(0);

      const events: FeedEvent[] = [];
      const stop = subscribe(({ event }) => events.push(event));
      runDigestTick();
      stop();
      expect(events.filter((event) => event.type === 'digest')).toEqual([]);

      const feed = await as(1)({ method: 'GET', url: '/api/matches' });
      expect(feed.json().items).toHaveLength(3);

      // What is new after turning on is delivered as usual.
      arrive(subscriptionId, sourceId, 4);
      expect(pendingMatches(subscriptionId)).toHaveLength(mode === 'digest' ? 1 : 0);
    },
  );

  it('skips nothing when changing between modes without silence', async () => {
    const subscriptionId = await createSubscription();
    const sourceId = seedSource(subscriptionId, 'alpha');

    await setMode(subscriptionId, 'digest');
    arrive(subscriptionId, sourceId, 1);
    await setMode(subscriptionId, 'instant');

    expect(pendingMatches(subscriptionId)).toHaveLength(1);
  });
});

describe('sources', () => {
  it('rejects a private link with a clear message and without calling Telegram', async () => {
    const id = await createSubscription();
    const response = await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${id}/sources`,
      payload: { input: 'https://t.me/joinchat/AAAAAE' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error).toContain('private chat');
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM sources').get()).toEqual({ n: 0 });
  });
});

describe('keywords', () => {
  it('can be added in all three kinds', async () => {
    const subscriptionId = await createSubscription();

    for (const kind of ['include', 'require', 'exclude'] as const) {
      const response = await as(1)({
        method: 'POST',
        url: `/api/subscriptions/${subscriptionId}/keywords`,
        payload: { term: `слово-${kind}`, kind },
      });
      expect(response.statusCode).toBe(201);
    }

    const list = await as(1)({
      method: 'GET',
      url: `/api/subscriptions/${subscriptionId}/keywords`,
    });
    expect(list.json()).toHaveLength(3);
  });

  it('refuse duplicates', async () => {
    const subscriptionId = await createSubscription();
    const payload = { term: 'PS5', kind: 'include' as const };

    await as(1)({ method: 'POST', url: `/api/subscriptions/${subscriptionId}/keywords`, payload });
    const second = await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${subscriptionId}/keywords`,
      payload,
    });

    expect(second.statusCode).toBe(409);
  });

  it('refuse a word made of punctuation only', async () => {
    const subscriptionId = await createSubscription();
    const response = await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${subscriptionId}/keywords`,
      payload: { term: '!!!', kind: 'include' },
    });
    expect(response.statusCode).toBe(400);
  });

  it('refuse a source of another subscription', async () => {
    const first = await createSubscription('First');
    const second = await createSubscription('Second');
    const sourceId = seedSource(second, 'other');

    const response = await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${first}/keywords`,
      payload: { term: 'PS5', kind: 'include', source_id: sourceId },
    });
    expect(response.statusCode).toBe(400);
  });

  describe('in bulk', () => {
    const bulk = (subscriptionId: number, payload: Record<string, unknown>, userId = 1) =>
      as(userId)({
        method: 'POST',
        url: `/api/subscriptions/${subscriptionId}/keywords/bulk`,
        payload,
      });
    const stored = (subscriptionId: number) =>
      getDb()
        .prepare('SELECT term, kind, source_id FROM keywords WHERE subscription_id = ? ORDER BY id')
        .all(subscriptionId);

    it('adds shared words of all three kinds in one request', async () => {
      const subscriptionId = await createSubscription();

      const response = await bulk(subscriptionId, {
        require: ['vue'],
        include: ['nuxt', 'pinia', 'вью'],
        exclude: ['ищу работу'],
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().added).toHaveLength(5);
      expect(response.json().skipped).toEqual([]);
      expect(stored(subscriptionId)).toEqual([
        { term: 'vue', kind: 'require', source_id: null },
        { term: 'nuxt', kind: 'include', source_id: null },
        { term: 'pinia', kind: 'include', source_id: null },
        { term: 'вью', kind: 'include', source_id: null },
        { term: 'ищу работу', kind: 'exclude', source_id: null },
      ]);
    });

    it('skips duplicates by normalised form, empty lines and bad words', async () => {
      const subscriptionId = await createSubscription();
      await as(1)({
        method: 'POST',
        url: `/api/subscriptions/${subscriptionId}/keywords`,
        payload: { term: 'PS5', kind: 'include' },
      });

      const response = await bulk(subscriptionId, {
        include: ['ps5', 'Vue.js', 'vue js', '   ', '!!!', 'x'.repeat(101), 'ёлка'],
        // The same term in another kind is a different keyword and is added.
        exclude: ['ps5'],
      });

      expect(
        response
          .json()
          .added.map((row: { term: string; kind: string }) => `${row.kind}:${row.term}`),
      ).toEqual(['include:Vue.js', 'include:ёлка', 'exclude:ps5']);
      expect(response.json().skipped).toEqual([
        { kind: 'include', term: 'ps5', reason: 'duplicate' },
        { kind: 'include', term: 'vue js', reason: 'duplicate' },
        { kind: 'include', term: '!!!', reason: 'only_punctuation' },
        { kind: 'include', term: 'x'.repeat(101), reason: 'too_long' },
      ]);
    });

    it('does not count a word that only a source has as a duplicate', async () => {
      const subscriptionId = await createSubscription();
      const sourceId = seedSource(subscriptionId, 'channel');
      await as(1)({
        method: 'POST',
        url: `/api/subscriptions/${subscriptionId}/keywords`,
        payload: { term: 'ps5', kind: 'include', source_id: sourceId },
      });

      const response = await bulk(subscriptionId, { include: ['ps5'] });

      expect(response.json().added).toHaveLength(1);
      expect(stored(subscriptionId)).toHaveLength(2);
    });

    it('refuses more words than the limit and adds nothing', async () => {
      const subscriptionId = await createSubscription();
      const include = Array.from({ length: 301 }, (_, index) => `слово${index}`);

      const response = await bulk(subscriptionId, { include });

      expect(response.statusCode).toBe(400);
      expect(stored(subscriptionId)).toEqual([]);
    });

    it('does not work on someone else’s subscription', async () => {
      const subscriptionId = await createSubscription();

      const response = await bulk(subscriptionId, { include: ['ps5'] }, 2);

      expect(response.statusCode).toBe(404);
      expect(stored(subscriptionId)).toEqual([]);
    });
  });
});

describe('feed and statistics', () => {
  it('returns an empty feed and zero counters on a clean database', async () => {
    const matches = await as(1)({ method: 'GET', url: '/api/matches' });
    expect(matches.json()).toEqual({ items: [], nextCursor: null });

    const stats = await as(1)({ method: 'GET', url: '/api/stats' });
    expect(stats.json()).toMatchObject({ unreadTotal: 0, floodWaitUntil: null, hasSession: false });
  });

  it('counts unread per subscription and can mark all as read', async () => {
    const subscriptionId = await createSubscription();
    const sourceId = seedSource(subscriptionId, 'x');
    getDb()
      .prepare(
        `INSERT INTO matches (subscription_id, source_id, tg_message_id, text, text_hash,
                              message_date, link, created_at)
         VALUES (?, ?, 1, 'продам PS5', 'h1', 0, 'https://t.me/x/1', 0)`,
      )
      .run(subscriptionId, sourceId);

    const subscriptions = await as(1)({ method: 'GET', url: '/api/subscriptions' });
    expect(subscriptions.json()[0].unread).toBe(1);

    const readAll = await as(1)({ method: 'POST', url: '/api/matches/read-all' });
    expect(readAll.json()).toEqual({ updated: 1 });

    const stats = await as(1)({ method: 'GET', url: '/api/stats' });
    expect(stats.json().unreadTotal).toBe(0);
  });
});

describe('reusing sources', () => {
  it('keeps one source in several subscriptions', async () => {
    const gaming = await createSubscription('Gaming console');
    const news = await createSubscription('Tech');
    const sourceId = seedSource(gaming, 'baraholka');

    const linked = await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${news}/sources`,
      payload: { source_id: sourceId },
    });

    expect(linked.statusCode).toBe(201);
    expect(linked.json()).toMatchObject({ source_id: sourceId, subscription_id: news });

    // There is still one source record, so Telegram is polled once.
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM sources').get()).toEqual({ n: 1 });
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM subscription_sources').get()).toEqual({
      n: 2,
    });

    for (const subscriptionId of [gaming, news]) {
      const list = await as(1)({
        method: 'GET',
        url: `/api/subscriptions/${subscriptionId}/sources`,
      });
      expect(list.json()).toHaveLength(1);
    }
  });

  it('does not create a second source when the same link is added to another one', async () => {
    const first = await createSubscription('First');
    const second = await createSubscription('Second');
    seedSource(first, 'baraholka');

    const response = await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${second}/sources`,
      payload: { input: 'https://t.me/baraholka' },
    });

    expect(response.statusCode).toBe(201);
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM sources').get()).toEqual({ n: 1 });
  });

  it('does not duplicate a repeated add to the same subscription', async () => {
    const subscriptionId = await createSubscription();
    const sourceId = seedSource(subscriptionId, 'baraholka');

    const response = await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${subscriptionId}/sources`,
      payload: { source_id: sourceId },
    });

    expect(response.statusCode).toBe(200);
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM subscription_sources').get()).toEqual({
      n: 1,
    });
  });

  it('marks a link to a new subscription for a history catch-up', async () => {
    const first = await createSubscription('First');
    const second = await createSubscription('Second');
    const sourceId = seedSource(first, 'baraholka');

    const linked = await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${second}/sources`,
      payload: { source_id: sourceId },
    });

    // The source’s shared cursor has moved on, so without a catch-up the new
    // subscription would stay empty until the next post.
    expect(linked.json().catch_up_pending).toBe(1);
  });

  it('keeps the settings of links independent', async () => {
    const first = await createSubscription('First');
    const second = await createSubscription('Second');
    const sourceId = seedSource(first, 'baraholka');
    const linked = await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${second}/sources`,
      payload: { source_id: sourceId },
    });

    await as(1)({
      method: 'PATCH',
      url: `/api/bindings/${linked.json().binding_id}`,
      payload: { use_own_keywords_only: true, enabled: false },
    });

    const inFirst = await as(1)({ method: 'GET', url: `/api/subscriptions/${first}/sources` });
    expect(inFirst.json()[0]).toMatchObject({ use_own_keywords_only: 0, enabled: 1 });

    const inSecond = await as(1)({ method: 'GET', url: `/api/subscriptions/${second}/sources` });
    expect(inSecond.json()[0]).toMatchObject({ use_own_keywords_only: 1, enabled: 0 });
  });

  it('leaves other subscriptions alone when removed from one', async () => {
    const first = await createSubscription('First');
    const second = await createSubscription('Second');
    const sourceId = seedSource(first, 'baraholka');
    const linked = await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${second}/sources`,
      payload: { source_id: sourceId },
    });

    const removed = await as(1)({
      method: 'DELETE',
      url: `/api/bindings/${linked.json().binding_id}`,
    });
    expect(removed.statusCode).toBe(204);

    // The source stayed because the first subscription uses it.
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM sources').get()).toEqual({ n: 1 });
    const inFirst = await as(1)({ method: 'GET', url: `/api/subscriptions/${first}/sources` });
    expect(inFirst.json()).toHaveLength(1);
  });

  it('is deleted when removed from the last subscription', async () => {
    const subscriptionId = await createSubscription();
    seedSource(subscriptionId, 'baraholka');
    const list = await as(1)({
      method: 'GET',
      url: `/api/subscriptions/${subscriptionId}/sources`,
    });

    await as(1)({ method: 'DELETE', url: `/api/bindings/${list.json()[0].binding_id}` });

    expect(getDb().prepare('SELECT COUNT(*) AS n FROM sources').get()).toEqual({ n: 0 });
  });

  it('takes away only the matches of the subscription it is removed from', async () => {
    const first = await createSubscription('First');
    const second = await createSubscription('Second');
    const sourceId = seedSource(first, 'baraholka');
    const linked = await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${second}/sources`,
      payload: { source_id: sourceId },
    });

    const insert = getDb().prepare(
      `INSERT INTO matches (subscription_id, source_id, tg_message_id, text, text_hash,
                            message_date, link, created_at)
       VALUES (?, ?, 1, 'продам PS5', 'h1', 0, 'https://t.me/baraholka/1', 0)`,
    );
    insert.run(first, sourceId);
    insert.run(second, sourceId);

    await as(1)({ method: 'DELETE', url: `/api/bindings/${linked.json().binding_id}` });

    const remaining = getDb().prepare('SELECT subscription_id AS g FROM matches').all();
    expect(remaining).toEqual([{ g: first }]);
  });

  it('shows in the common list where each source is used', async () => {
    const first = await createSubscription('First');
    const second = await createSubscription('Second');
    const sourceId = seedSource(first, 'baraholka');
    await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${second}/sources`,
      payload: { source_id: sourceId },
    });

    const all = await as(1)({ method: 'GET', url: '/api/sources' });
    expect(all.json()).toHaveLength(1);
    expect(all.json()[0].subscription_names).toContain('First');
    expect(all.json()[0].subscription_names).toContain('Second');
  });
});
