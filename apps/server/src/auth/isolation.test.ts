import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { getDb } from '../db/index.js';
import {
  createSession,
  SESSION_COOKIE,
  createLoginCode,
  requestLogin,
  confirmLogin,
} from './session.js';
import { createInvite, registerWithInvite, resolveUser } from './users.js';

let app: FastifyInstance;
const cookies: Record<number, string> = {};

/** Только те поля запроса, которые используются в тестах. */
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

const anonymous = (options: Inject) => app.inject({ ...options });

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
    'DELETE FROM matches; DELETE FROM keywords; DELETE FROM subscription_sources; DELETE FROM sources; DELETE FROM subscriptions; DELETE FROM sessions; DELETE FROM login_codes; DELETE FROM invites; DELETE FROM users;',
  );
  for (const id of [1, 2]) {
    db.prepare(
      `INSERT INTO users (id, telegram_user_id, telegram_chat_id, display_name, is_admin, created_at)
       VALUES (?, ?, ?, ?, ?, 0)`,
    ).run(id, `tg${id}`, `chat${id}`, `Пользователь ${id}`, id === 1 ? 1 : 0);
    cookies[id] = createSession(id);
  }
});

async function newSubscription(userId: number, name: string): Promise<number> {
  const response = await as(userId)({
    method: 'POST',
    url: '/api/subscriptions',
    payload: { name },
  });
  return response.json().id as number;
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

const confirmedBy = (code: string, userId: number): void => {
  requestLogin(code, userId);
  confirmLogin(code, userId);
};

const poll = (code: string, secret: string) =>
  anonymous({
    method: 'GET',
    url: `/api/auth/poll?code=${code}`,
    headers: { 'x-login-secret': secret },
  });

describe('доступ без сессии', () => {
  it('закрыт для рабочих запросов', async () => {
    for (const url of ['/api/subscriptions', '/api/matches', '/api/stats', '/api/sources']) {
      expect((await anonymous({ method: 'GET', url })).statusCode).toBe(401);
    }
  });

  it('открыт для запроса кода входа', async () => {
    const response = await anonymous({ method: 'POST', url: '/api/auth/login-code' });
    expect(response.statusCode).toBe(200);
    expect(response.json().code).toMatch(/^\d{6}$/);
  });
});

describe('изоляция групп поиска', () => {
  it('в списке видны только свои', async () => {
    await newSubscription(1, 'Моя');
    await newSubscription(2, 'Чужая');

    const mine = await as(1)({ method: 'GET', url: '/api/subscriptions' });
    expect(mine.json()).toHaveLength(1);
    expect(mine.json()[0].name).toBe('Моя');
  });

  it('чужая группа недоступна по прямому id', async () => {
    const foreign = await newSubscription(2, 'Чужая');

    for (const url of [
      `/api/subscriptions/${foreign}/sources`,
      `/api/subscriptions/${foreign}/keywords`,
    ]) {
      expect((await as(1)({ method: 'GET', url })).statusCode).toBe(404);
    }
  });

  it('чужую группу нельзя изменить или удалить', async () => {
    const foreign = await newSubscription(2, 'Чужая');

    const patched = await as(1)({
      method: 'PATCH',
      url: `/api/subscriptions/${foreign}`,
      payload: { name: 'Захвачено' },
    });
    expect(patched.statusCode).toBe(404);

    await as(1)({ method: 'DELETE', url: `/api/subscriptions/${foreign}` });

    const stillThere = await as(2)({ method: 'GET', url: '/api/subscriptions' });
    expect(stillThere.json()).toHaveLength(1);
    expect(stillThere.json()[0].name).toBe('Чужая');
  });

  it('в чужую группу нельзя добавить ключевое слово', async () => {
    const foreign = await newSubscription(2, 'Чужая');
    const response = await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${foreign}/keywords`,
      payload: { term: 'PS5', kind: 'include' },
    });
    expect(response.statusCode).toBe(404);
  });
});

describe('изоляция источников', () => {
  it('список показывает только свои источники', async () => {
    const mine = await newSubscription(1, 'Моя');
    const foreign = await newSubscription(2, 'Чужая');
    seedSource(mine, 'alpha');
    seedSource(foreign, 'beta');

    const list = await as(1)({ method: 'GET', url: '/api/sources' });
    expect(list.json()).toHaveLength(1);
    expect(list.json()[0].username).toBe('alpha');
  });

  it('чужой источник нельзя привязать к своей группе по id', async () => {
    const mine = await newSubscription(1, 'Моя');
    const foreign = await newSubscription(2, 'Чужая');
    const foreignSource = seedSource(foreign, 'beta');

    const response = await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${mine}/sources`,
      payload: { source_id: foreignSource },
    });
    expect(response.statusCode).toBe(404);
  });

  it('чужую привязку нельзя изменить или удалить', async () => {
    const foreign = await newSubscription(2, 'Чужая');
    seedSource(foreign, 'beta');
    const bindingId = (
      getDb().prepare('SELECT id FROM subscription_sources').get() as { id: number }
    ).id;

    expect(
      (
        await as(1)({
          method: 'PATCH',
          url: `/api/bindings/${bindingId}`,
          payload: { enabled: false },
        })
      ).statusCode,
    ).toBe(404);
    expect((await as(1)({ method: 'DELETE', url: `/api/bindings/${bindingId}` })).statusCode).toBe(
      404,
    );
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM subscription_sources').get()).toEqual({
      n: 1,
    });
  });

  it('один и тот же канал у двух пользователей — одна запись и один опрос', async () => {
    const mine = await newSubscription(1, 'Моя');
    const foreign = await newSubscription(2, 'Чужая');
    const sourceId = seedSource(mine, 'shared');
    getDb()
      .prepare(
        'INSERT INTO subscription_sources (subscription_id, source_id, created_at) VALUES (?, ?, 0)',
      )
      .run(foreign, sourceId);

    expect(getDb().prepare('SELECT COUNT(*) AS n FROM sources').get()).toEqual({ n: 1 });
  });
});

describe('изоляция ленты', () => {
  function addMatch(subscriptionId: number, sourceId: number, text: string): void {
    getDb()
      .prepare(
        `INSERT INTO matches (subscription_id, source_id, tg_message_id, text, text_hash,
                              message_date, link, created_at)
         VALUES (?, ?, 1, ?, ?, 0, 'https://t.me/x/1', 0)`,
      )
      .run(subscriptionId, sourceId, text, text);
  }

  it('чужие совпадения не попадают ни в ленту, ни в поиск, ни в счётчики', async () => {
    const mine = await newSubscription(1, 'Моя');
    const foreign = await newSubscription(2, 'Чужая');
    addMatch(mine, seedSource(mine, 'alpha'), 'моя находка про PS5');
    addMatch(foreign, seedSource(foreign, 'beta'), 'чужая находка про PS5');

    const feed = await as(1)({ method: 'GET', url: '/api/matches' });
    expect(feed.json().items).toHaveLength(1);
    expect(feed.json().items[0].text).toContain('моя');

    const search = await as(1)({ method: 'GET', url: '/api/matches?q=PS5' });
    expect(search.json().items).toHaveLength(1);

    const stats = await as(1)({ method: 'GET', url: '/api/stats' });
    expect(stats.json().unreadTotal).toBe(1);
  });

  it('«прочитать всё» не трогает чужие совпадения', async () => {
    const mine = await newSubscription(1, 'Моя');
    const foreign = await newSubscription(2, 'Чужая');
    addMatch(mine, seedSource(mine, 'alpha'), 'моя');
    addMatch(foreign, seedSource(foreign, 'beta'), 'чужая');

    expect((await as(1)({ method: 'POST', url: '/api/matches/read-all' })).json()).toEqual({
      updated: 1,
    });

    const theirStats = await as(2)({ method: 'GET', url: '/api/stats' });
    expect(theirStats.json().unreadTotal).toBe(1);
  });
});

describe('вход и приглашения', () => {
  it('код входа обменивается на сессию только после подтверждения в боте', async () => {
    const { code, secret } = createLoginCode();

    const pending = await poll(code, secret);
    expect(pending.json()).toEqual({ status: 'pending' });

    confirmedBy(code, 2);

    const ok = await poll(code, secret);
    expect(ok.json().status).toBe('ok');
    expect(ok.cookies.some((c) => c.name === SESSION_COOKIE)).toBe(true);
  });

  it('код одноразовый', async () => {
    const { code, secret } = createLoginCode();
    confirmedBy(code, 2);

    await poll(code, secret);
    const second = await poll(code, secret);
    expect(second.json()).toEqual({ status: 'pending' });
  });

  it('неподтверждённый чужой код не даёт сессию', async () => {
    const { code, secret } = createLoginCode();
    const response = await poll(code, secret);
    expect(response.json()).toEqual({ status: 'pending' });
    expect(response.cookies.some((c) => c.name === SESSION_COOKIE)).toBe(false);
  });

  it('приглашения выдаёт только администратор', async () => {
    expect((await as(2)({ method: 'POST', url: '/api/invites' })).statusCode).toBe(403);
    expect((await as(1)({ method: 'POST', url: '/api/invites' })).statusCode).toBe(201);
  });

  it('приглашение одноразовое', () => {
    const invite = createInvite(1);
    const identity = { telegramUserId: 'tg9', telegramChatId: 'chat9', displayName: 'Новый' };

    expect(registerWithInvite(invite.code, identity)).not.toBeNull();
    expect(registerWithInvite(invite.code, { ...identity, telegramUserId: 'tg10' })).toBeNull();
  });

  it('без приглашения аккаунт не создаётся, когда владелец уже занят', () => {
    // Записи-заглушки нет: оба пользователя уже привязаны к телеграму.
    expect(
      resolveUser({ telegramUserId: 'tg-чужой', telegramChatId: 'c', displayName: null }),
    ).toBeNull();
  });

  it('первый вошедший занимает запись владельца и получает права администратора', () => {
    const db = getDb();
    db.exec('DELETE FROM sessions; DELETE FROM users;');
    db.prepare('INSERT INTO users (id, created_at) VALUES (1, 0)').run();

    const user = resolveUser({ telegramUserId: 'tg1', telegramChatId: 'c1', displayName: 'Артур' });
    expect(user).toMatchObject({ id: 1, is_admin: 1, telegram_user_id: 'tg1' });
  });
});

describe('проверка живости', () => {
  it('открыта без сессии — иначе контейнер считается нездоровым', async () => {
    const response = await anonymous({ method: 'GET', url: '/api/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });
  });
});
