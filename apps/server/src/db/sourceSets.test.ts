import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { getDb } from './index.js';
import { createSession, SESSION_COOKIE } from '../auth/session.js';

let app: FastifyInstance;
const cookies: Record<number, string> = {};

interface Inject {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  url: string;
  payload?: Record<string, unknown>;
  headers?: Record<string, string>;
}

const as = (userId: number) => (options: Inject) =>
  app.inject({
    ...options,
    headers: { ...options.headers, cookie: `${SESSION_COOKIE}=${cookies[userId]}` },
  });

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
    'DELETE FROM matches; DELETE FROM keywords; DELETE FROM subscription_source_sets; DELETE FROM source_set_items; DELETE FROM source_sets; DELETE FROM subscription_sources; DELETE FROM sources; DELETE FROM subscriptions; DELETE FROM sessions; DELETE FROM users;',
  );
  for (const id of [1, 2]) {
    db.prepare(
      'INSERT INTO users (id, telegram_user_id, telegram_chat_id, created_at) VALUES (?, ?, ?, 0)',
    ).run(id, `tg${id}`, `chat${id}`);
    cookies[id] = createSession(id);
  }
});

async function subscriptionOf(userId: number, name: string): Promise<number> {
  const response = await as(userId)({
    method: 'POST',
    url: '/api/subscriptions',
    payload: { name },
  });
  return response.json().id as number;
}

/** A resolved source added to the subscription directly. */
function seedSource(subscriptionId: number, username: string): number {
  const db = getDb();
  const sourceId = Number(
    db
      .prepare(
        `INSERT INTO sources (input, username, tg_peer_id, access_hash, title, status, created_at)
         VALUES (?, ?, '1', '1', ?, 'ok', 0)`,
      )
      .run(`t.me/${username}`, username, username).lastInsertRowid,
  );
  db.prepare(
    'INSERT INTO subscription_sources (subscription_id, source_id, created_at) VALUES (?, ?, 0)',
  ).run(subscriptionId, sourceId);
  return sourceId;
}

async function setWith(userId: number, name: string, sourceIds: number[]): Promise<number> {
  const created = await as(userId)({ method: 'POST', url: '/api/source-sets', payload: { name } });
  const setId = created.json().id as number;
  for (const sourceId of sourceIds) {
    await as(userId)({
      method: 'POST',
      url: `/api/source-sets/${setId}/sources`,
      payload: { source_id: sourceId },
    });
  }
  return setId;
}

const sourcesOf = async (subscriptionId: number, userId = 1) =>
  (await as(userId)({ method: 'GET', url: `/api/subscriptions/${subscriptionId}/sources` })).json();

describe('source sets', () => {
  it('adds all sources of an attached set to the subscription', async () => {
    const staging = await subscriptionOf(1, 'Staging');
    const set = await setWith(1, 'Second-hand', [
      seedSource(staging, 'alpha'),
      seedSource(staging, 'beta'),
    ]);

    const target = await subscriptionOf(1, 'Gaming console');
    expect(await sourcesOf(target)).toHaveLength(0);

    await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${target}/source-sets`,
      payload: { source_set_id: set },
    });

    expect(await sourcesOf(target)).toHaveLength(2);
  });

  it('brings a source added to a set later into every subscription', async () => {
    const staging = await subscriptionOf(1, 'Staging');
    const set = await setWith(1, 'Second-hand', [seedSource(staging, 'alpha')]);

    const first = await subscriptionOf(1, 'First');
    const second = await subscriptionOf(1, 'Second');
    for (const id of [first, second]) {
      await as(1)({
        method: 'POST',
        url: `/api/subscriptions/${id}/source-sets`,
        payload: { source_set_id: set },
      });
    }

    // The point of sets: add a channel once and it works everywhere.
    await as(1)({
      method: 'POST',
      url: `/api/source-sets/${set}/sources`,
      payload: { source_id: seedSource(staging, 'gamma') },
    });

    expect(await sourcesOf(first)).toHaveLength(2);
    expect(await sourcesOf(second)).toHaveLength(2);
  });

  it('removes a source from subscriptions when it leaves the set', async () => {
    const staging = await subscriptionOf(1, 'Staging');
    const alpha = seedSource(staging, 'alpha');
    const set = await setWith(1, 'Second-hand', [alpha, seedSource(staging, 'beta')]);
    const target = await subscriptionOf(1, 'Target');
    await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${target}/source-sets`,
      payload: { source_set_id: set },
    });

    await as(1)({ method: 'DELETE', url: `/api/source-sets/${set}/sources/${alpha}` });

    const remaining = await sourcesOf(target);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].username).toBe('beta');
  });

  /**
   * A link added by hand must not be taken over by a set being attached, or
   * detaching the set would take it away with its matches and keywords.
   */
  it('keeps a source added by hand through attaching and detaching a set', async () => {
    const staging = await subscriptionOf(1, 'Staging');
    const shared = seedSource(staging, 'common');
    const set = await setWith(1, 'Second-hand', [shared]);

    const target = await subscriptionOf(1, 'Target');
    // The user has already added the very same source to the subscription by hand.
    getDb()
      .prepare(
        'INSERT INTO subscription_sources (subscription_id, source_id, created_at) VALUES (?, ?, 0)',
      )
      .run(target, shared);
    getDb()
      .prepare(
        `INSERT INTO matches (subscription_id, source_id, tg_message_id, text, text_hash,
                              message_date, link, created_at)
         VALUES (?, ?, 1, 'find', 'h', 0, 'https://t.me/x/1', 0)`,
      )
      .run(target, shared);

    await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${target}/source-sets`,
      payload: { source_set_id: set },
    });

    // Attaching the set must not take over the existing link.
    expect(
      getDb()
        .prepare(
          'SELECT from_source_set_id AS s FROM subscription_sources WHERE subscription_id = ?',
        )
        .get(target),
    ).toEqual({ s: null });

    await as(1)({ method: 'DELETE', url: `/api/subscriptions/${target}/source-sets/${set}` });

    expect(await sourcesOf(target)).toHaveLength(1);
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM matches').get()).toEqual({ n: 1 });
  });

  it('leaves a manual link elsewhere alone when a source leaves the set', async () => {
    const staging = await subscriptionOf(1, 'Staging');
    const shared = seedSource(staging, 'common');
    const set = await setWith(1, 'Second-hand', [shared]);
    const target = await subscriptionOf(1, 'Target');
    await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${target}/source-sets`,
      payload: { source_set_id: set },
    });

    await as(1)({ method: 'DELETE', url: `/api/source-sets/${set}/sources/${shared}` });

    // In “Target” the source came from the set and goes with it; in “Staging” it
    // was added by hand and stays.
    expect(await sourcesOf(target)).toHaveLength(0);
    expect(await sourcesOf(staging)).toHaveLength(1);
  });

  it('removes the sources a set brought when the set is detached', async () => {
    const staging = await subscriptionOf(1, 'Staging');
    const set = await setWith(1, 'Second-hand', [seedSource(staging, 'alpha')]);
    const target = await subscriptionOf(1, 'Target');
    await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${target}/source-sets`,
      payload: { source_set_id: set },
    });
    expect(await sourcesOf(target)).toHaveLength(1);

    await as(1)({ method: 'DELETE', url: `/api/subscriptions/${target}/source-sets/${set}` });
    expect(await sourcesOf(target)).toHaveLength(0);
  });

  it('does not delete the sources when a set is deleted', async () => {
    const staging = await subscriptionOf(1, 'Staging');
    const set = await setWith(1, 'Second-hand', [seedSource(staging, 'alpha')]);

    await as(1)({ method: 'DELETE', url: `/api/source-sets/${set}` });

    expect(getDb().prepare('SELECT COUNT(*) AS n FROM sources').get()).toEqual({ n: 1 });
    expect(await sourcesOf(staging)).toHaveLength(1);
  });

  it('counts the sources of a set and where it is used', async () => {
    const staging = await subscriptionOf(1, 'Staging');
    const set = await setWith(1, 'Second-hand', [
      seedSource(staging, 'alpha'),
      seedSource(staging, 'beta'),
    ]);
    const target = await subscriptionOf(1, 'Target');
    await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${target}/source-sets`,
      payload: { source_set_id: set },
    });

    const list = (await as(1)({ method: 'GET', url: '/api/source-sets' })).json();
    expect(list[0]).toMatchObject({ source_count: 2, subscription_count: 1 });
  });
});

describe('isolation of sets', () => {
  it('hides someone else’s set and does not attach it', async () => {
    const theirStaging = await subscriptionOf(2, 'Their staging');
    const theirSet = await setWith(2, 'Their set', [seedSource(theirStaging, 'alpha')]);
    const mine = await subscriptionOf(1, 'Mine');

    expect((await as(1)({ method: 'GET', url: '/api/source-sets' })).json()).toHaveLength(0);

    const attached = await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${mine}/source-sets`,
      payload: { source_set_id: theirSet },
    });
    expect(attached.statusCode).toBe(404);
  });

  it('does not let anyone put someone else’s source into their set', async () => {
    const theirStaging = await subscriptionOf(2, 'Their staging');
    const theirSource = seedSource(theirStaging, 'foreign');
    const mySet = await setWith(1, 'My set', []);

    const response = await as(1)({
      method: 'POST',
      url: `/api/source-sets/${mySet}/sources`,
      payload: { source_id: theirSource },
    });
    expect(response.statusCode).toBe(404);
  });

  it('does not let anyone rename or delete someone else’s set', async () => {
    const theirSet = await setWith(2, 'Their set', []);

    expect(
      (
        await as(1)({
          method: 'PATCH',
          url: `/api/source-sets/${theirSet}`,
          payload: { name: 'Mine now' },
        })
      ).statusCode,
    ).toBe(404);
    await as(1)({ method: 'DELETE', url: `/api/source-sets/${theirSet}` });
    expect((await as(2)({ method: 'GET', url: '/api/source-sets' })).json()).toHaveLength(1);
  });
});
