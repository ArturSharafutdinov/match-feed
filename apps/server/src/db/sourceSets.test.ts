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

/** Резолвленный источник, привязанный к подписке напрямую. */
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

describe('наборы источников', () => {
  it('подключение набора добавляет все его источники в подписку', async () => {
    const staging = await subscriptionOf(1, 'Заготовка');
    const set = await setWith(1, 'б/у товары', [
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

  it('источник, добавленный в набор позже, появляется во всех подписках', async () => {
    const staging = await subscriptionOf(1, 'Заготовка');
    const set = await setWith(1, 'б/у товары', [seedSource(staging, 'alpha')]);

    const first = await subscriptionOf(1, 'Первая');
    const second = await subscriptionOf(1, 'Вторая');
    for (const id of [first, second]) {
      await as(1)({
        method: 'POST',
        url: `/api/subscriptions/${id}/source-sets`,
        payload: { source_set_id: set },
      });
    }

    // Это и есть смысл наборов: добавили барахолку один раз — работает везде.
    await as(1)({
      method: 'POST',
      url: `/api/source-sets/${set}/sources`,
      payload: { source_id: seedSource(staging, 'gamma') },
    });

    expect(await sourcesOf(first)).toHaveLength(2);
    expect(await sourcesOf(second)).toHaveLength(2);
  });

  it('удаление источника из набора убирает его из подписок', async () => {
    const staging = await subscriptionOf(1, 'Заготовка');
    const alpha = seedSource(staging, 'alpha');
    const set = await setWith(1, 'б/у товары', [alpha, seedSource(staging, 'beta')]);
    const target = await subscriptionOf(1, 'Цель');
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
   * Ручная связь не должна «присваиваться» набору при его подключении: иначе
   * отключение набора унесло бы её вместе с совпадениями и ключевыми словами.
   */
  it('источник, добавленный вручную, переживает подключение и отключение набора', async () => {
    const staging = await subscriptionOf(1, 'Заготовка');
    const shared = seedSource(staging, 'общий');
    const set = await setWith(1, 'б/у товары', [shared]);

    const target = await subscriptionOf(1, 'Цель');
    // Тот же самый источник пользователь уже добавил в подписку руками.
    getDb()
      .prepare(
        'INSERT INTO subscription_sources (subscription_id, source_id, created_at) VALUES (?, ?, 0)',
      )
      .run(target, shared);
    getDb()
      .prepare(
        `INSERT INTO matches (subscription_id, source_id, tg_message_id, text, text_hash,
                              message_date, link, created_at)
         VALUES (?, ?, 1, 'находка', 'h', 0, 'https://t.me/x/1', 0)`,
      )
      .run(target, shared);

    await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${target}/source-sets`,
      payload: { source_set_id: set },
    });

    // Подключение набора не должно присваивать себе уже существующую связь.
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

  it('удаление источника из набора не трогает ручную связь в другой подписке', async () => {
    const staging = await subscriptionOf(1, 'Заготовка');
    const shared = seedSource(staging, 'общий');
    const set = await setWith(1, 'б/у товары', [shared]);
    const target = await subscriptionOf(1, 'Цель');
    await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${target}/source-sets`,
      payload: { source_set_id: set },
    });

    await as(1)({ method: 'DELETE', url: `/api/source-sets/${set}/sources/${shared}` });

    // В «Цель» источник пришёл из набора и уходит вместе с ним, а в «Заготовке»
    // он был добавлен вручную и остаётся.
    expect(await sourcesOf(target)).toHaveLength(0);
    expect(await sourcesOf(staging)).toHaveLength(1);
  });

  it('отключение набора убирает пришедшие из него источники', async () => {
    const staging = await subscriptionOf(1, 'Заготовка');
    const set = await setWith(1, 'б/у товары', [seedSource(staging, 'alpha')]);
    const target = await subscriptionOf(1, 'Цель');
    await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${target}/source-sets`,
      payload: { source_set_id: set },
    });
    expect(await sourcesOf(target)).toHaveLength(1);

    await as(1)({ method: 'DELETE', url: `/api/subscriptions/${target}/source-sets/${set}` });
    expect(await sourcesOf(target)).toHaveLength(0);
  });

  it('удаление набора не удаляет сами источники', async () => {
    const staging = await subscriptionOf(1, 'Заготовка');
    const set = await setWith(1, 'б/у товары', [seedSource(staging, 'alpha')]);

    await as(1)({ method: 'DELETE', url: `/api/source-sets/${set}` });

    expect(getDb().prepare('SELECT COUNT(*) AS n FROM sources').get()).toEqual({ n: 1 });
    expect(await sourcesOf(staging)).toHaveLength(1);
  });

  it('счётчики показывают состав набора и где он используется', async () => {
    const staging = await subscriptionOf(1, 'Заготовка');
    const set = await setWith(1, 'б/у товары', [
      seedSource(staging, 'alpha'),
      seedSource(staging, 'beta'),
    ]);
    const target = await subscriptionOf(1, 'Цель');
    await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${target}/source-sets`,
      payload: { source_set_id: set },
    });

    const list = (await as(1)({ method: 'GET', url: '/api/source-sets' })).json();
    expect(list[0]).toMatchObject({ source_count: 2, subscription_count: 1 });
  });
});

describe('изоляция наборов', () => {
  it('чужой набор не виден и не подключается', async () => {
    const theirStaging = await subscriptionOf(2, 'Их заготовка');
    const theirSet = await setWith(2, 'Их набор', [seedSource(theirStaging, 'alpha')]);
    const mine = await subscriptionOf(1, 'Моя');

    expect((await as(1)({ method: 'GET', url: '/api/source-sets' })).json()).toHaveLength(0);

    const attached = await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${mine}/source-sets`,
      payload: { source_set_id: theirSet },
    });
    expect(attached.statusCode).toBe(404);
  });

  it('чужой источник нельзя положить в свой набор', async () => {
    const theirStaging = await subscriptionOf(2, 'Их заготовка');
    const theirSource = seedSource(theirStaging, 'чужой');
    const mySet = await setWith(1, 'Мой набор', []);

    const response = await as(1)({
      method: 'POST',
      url: `/api/source-sets/${mySet}/sources`,
      payload: { source_id: theirSource },
    });
    expect(response.statusCode).toBe(404);
  });

  it('чужой набор нельзя переименовать или удалить', async () => {
    const theirSet = await setWith(2, 'Их набор', []);

    expect(
      (
        await as(1)({
          method: 'PATCH',
          url: `/api/source-sets/${theirSet}`,
          payload: { name: 'Моё' },
        })
      ).statusCode,
    ).toBe(404);
    await as(1)({ method: 'DELETE', url: `/api/source-sets/${theirSet}` });
    expect((await as(2)({ method: 'GET', url: '/api/source-sets' })).json()).toHaveLength(1);
  });
});
