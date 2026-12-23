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
}

const as = (userId: number) => (options: Inject) =>
  app.inject({ ...options, headers: { cookie: `${SESSION_COOKIE}=${cookies[userId]}` } });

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
      'INSERT INTO users (id, telegram_user_id, telegram_chat_id, display_name, created_at) VALUES (?, ?, ?, ?, 0)',
    ).run(id, `tg${id}`, `chat${id}`, `Member ${id}`);
    cookies[id] = createSession(id);
  }
});

async function subscriptionOf(userId: number, name: string): Promise<number> {
  return (await as(userId)({ method: 'POST', url: '/api/subscriptions', payload: { name } })).json()
    .id as number;
}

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
  const setId = (
    await as(userId)({ method: 'POST', url: '/api/source-sets', payload: { name } })
  ).json().id as number;
  for (const sourceId of sourceIds) {
    await as(userId)({
      method: 'POST',
      url: `/api/source-sets/${setId}/sources`,
      payload: { source_id: sourceId },
    });
  }
  return setId;
}

const publish = (userId: number, setId: number, shared: boolean) =>
  as(userId)({ method: 'PATCH', url: `/api/source-sets/${setId}`, payload: { is_shared: shared } });

const listSets = async (userId: number) =>
  (await as(userId)({ method: 'GET', url: '/api/source-sets' })).json();

const sourcesOf = async (userId: number, subscriptionId: number) =>
  (await as(userId)({ method: 'GET', url: `/api/subscriptions/${subscriptionId}/sources` })).json();

describe('shared source sets', () => {
  it('hides an unpublished set from others and does not attach it', async () => {
    const mine = await subscriptionOf(1, 'Mine');
    const set = await setWith(1, 'Flea markets', [seedSource(mine, 'alpha')]);

    expect(await listSets(2)).toHaveLength(0);

    const theirs = await subscriptionOf(2, 'Theirs');
    const attach = await as(2)({
      method: 'POST',
      url: `/api/subscriptions/${theirs}/source-sets`,
      payload: { source_set_id: set },
    });
    expect(attach.statusCode).toBe(404);
  });

  it('shows a published set to everyone and attaches it', async () => {
    const mine = await subscriptionOf(1, 'Mine');
    const set = await setWith(1, 'Flea markets', [
      seedSource(mine, 'alpha'),
      seedSource(mine, 'beta'),
    ]);
    await publish(1, set, true);

    const visible = await listSets(2);
    expect(visible).toHaveLength(1);
    expect(visible[0]).toMatchObject({ name: 'Flea markets', is_own: 0, owner_name: 'Member 1' });

    const theirs = await subscriptionOf(2, 'Theirs');
    await as(2)({
      method: 'POST',
      url: `/api/subscriptions/${theirs}/source-sets`,
      payload: { source_set_id: set },
    });

    expect(await sourcesOf(2, theirs)).toHaveLength(2);
  });

  it('keeps the link live: a source the author adds reaches other subscriptions', async () => {
    const mine = await subscriptionOf(1, 'Mine');
    const set = await setWith(1, 'Flea markets', [seedSource(mine, 'alpha')]);
    await publish(1, set, true);

    const theirs = await subscriptionOf(2, 'Theirs');
    await as(2)({
      method: 'POST',
      url: `/api/subscriptions/${theirs}/source-sets`,
      payload: { source_set_id: set },
    });

    await as(1)({
      method: 'POST',
      url: `/api/source-sets/${set}/sources`,
      payload: { source_id: seedSource(mine, 'gamma') },
    });

    expect(await sourcesOf(2, theirs)).toHaveLength(2);
  });

  it('lets others read a set but not change it', async () => {
    const mine = await subscriptionOf(1, 'Mine');
    const set = await setWith(1, 'Flea markets', [seedSource(mine, 'alpha')]);
    await publish(1, set, true);

    expect(
      (await as(2)({ method: 'GET', url: `/api/source-sets/${set}/sources` })).json(),
    ).toHaveLength(1);

    const rename = await as(2)({
      method: 'PATCH',
      url: `/api/source-sets/${set}`,
      payload: { name: 'Mine now' },
    });
    expect(rename.statusCode).toBe(404);

    const theirSub = await subscriptionOf(2, 'Theirs');
    const add = await as(2)({
      method: 'POST',
      url: `/api/source-sets/${set}/sources`,
      payload: { source_id: seedSource(theirSub, 'delta') },
    });
    expect(add.statusCode).toBe(404);
  });

  it('cuts the link on unpublishing but takes no attached sources away', async () => {
    const mine = await subscriptionOf(1, 'Mine');
    const set = await setWith(1, 'Flea markets', [seedSource(mine, 'alpha')]);
    await publish(1, set, true);

    const theirs = await subscriptionOf(2, 'Theirs');
    await as(2)({
      method: 'POST',
      url: `/api/subscriptions/${theirs}/source-sets`,
      payload: { source_set_id: set },
    });
    expect(await sourcesOf(2, theirs)).toHaveLength(1);

    await publish(1, set, false);

    // The source stayed: what someone follows does not stop silently.
    expect(await sourcesOf(2, theirs)).toHaveLength(1);
    // But the set is detached, and the author’s new sources no longer arrive.
    expect(
      (await as(2)({ method: 'GET', url: `/api/subscriptions/${theirs}/source-sets` })).json(),
    ).toHaveLength(0);

    await as(1)({
      method: 'POST',
      url: `/api/source-sets/${set}/sources`,
      payload: { source_id: seedSource(mine, 'gamma') },
    });
    expect(await sourcesOf(2, theirs)).toHaveLength(1);
  });

  it('keeps the set on the author’s own subscription after unpublishing', async () => {
    const mine = await subscriptionOf(1, 'Mine');
    const set = await setWith(1, 'Flea markets', [seedSource(mine, 'alpha')]);
    await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${mine}/source-sets`,
      payload: { source_set_id: set },
    });

    await publish(1, set, true);
    await publish(1, set, false);

    expect(
      (await as(1)({ method: 'GET', url: `/api/subscriptions/${mine}/source-sets` })).json(),
    ).toHaveLength(1);
  });

  it('tells the author how many subscriptions of others use the set', async () => {
    const mine = await subscriptionOf(1, 'Mine');
    const set = await setWith(1, 'Flea markets', [seedSource(mine, 'alpha')]);
    await publish(1, set, true);

    const theirs = await subscriptionOf(2, 'Theirs');
    await as(2)({
      method: 'POST',
      url: `/api/subscriptions/${theirs}/source-sets`,
      payload: { source_set_id: set },
    });

    const own = (await listSets(1)).find((candidate: { id: number }) => candidate.id === set);
    expect(own.used_by_others).toBe(1);
    // The count of one’s own subscriptions is not inflated by other people’s.
    expect(own.subscription_count).toBe(0);
  });
});
