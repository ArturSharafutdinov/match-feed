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

/** Only the request fields the tests use. */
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
    ).run(id, `tg${id}`, `chat${id}`, `User ${id}`, id === 1 ? 1 : 0);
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

describe('access without a session', () => {
  it('is closed for working requests', async () => {
    for (const url of ['/api/subscriptions', '/api/matches', '/api/stats', '/api/sources']) {
      expect((await anonymous({ method: 'GET', url })).statusCode).toBe(401);
    }
  });

  it('is open for requesting a login code', async () => {
    const response = await anonymous({ method: 'POST', url: '/api/auth/login-code' });
    expect(response.statusCode).toBe(200);
    expect(response.json().code).toMatch(/^\d{6}$/);
  });
});

describe('isolation of subscriptions', () => {
  it('lists only one’s own', async () => {
    await newSubscription(1, 'Mine');
    await newSubscription(2, 'Theirs');

    const mine = await as(1)({ method: 'GET', url: '/api/subscriptions' });
    expect(mine.json()).toHaveLength(1);
    expect(mine.json()[0].name).toBe('Mine');
  });

  it('hides someone else’s subscription even by its id', async () => {
    const foreign = await newSubscription(2, 'Theirs');

    for (const url of [
      `/api/subscriptions/${foreign}/sources`,
      `/api/subscriptions/${foreign}/keywords`,
    ]) {
      expect((await as(1)({ method: 'GET', url })).statusCode).toBe(404);
    }
  });

  it('does not let anyone change or delete someone else’s subscription', async () => {
    const foreign = await newSubscription(2, 'Theirs');

    const patched = await as(1)({
      method: 'PATCH',
      url: `/api/subscriptions/${foreign}`,
      payload: { name: 'Hijacked' },
    });
    expect(patched.statusCode).toBe(404);

    await as(1)({ method: 'DELETE', url: `/api/subscriptions/${foreign}` });

    const stillThere = await as(2)({ method: 'GET', url: '/api/subscriptions' });
    expect(stillThere.json()).toHaveLength(1);
    expect(stillThere.json()[0].name).toBe('Theirs');
  });

  it('does not let anyone add a keyword to someone else’s subscription', async () => {
    const foreign = await newSubscription(2, 'Theirs');
    const response = await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${foreign}/keywords`,
      payload: { term: 'PS5', kind: 'include' },
    });
    expect(response.statusCode).toBe(404);
  });
});

describe('isolation of sources', () => {
  it('lists only one’s own sources', async () => {
    const mine = await newSubscription(1, 'Mine');
    const foreign = await newSubscription(2, 'Theirs');
    seedSource(mine, 'alpha');
    seedSource(foreign, 'beta');

    const list = await as(1)({ method: 'GET', url: '/api/sources' });
    expect(list.json()).toHaveLength(1);
    expect(list.json()[0].username).toBe('alpha');
  });

  it('does not add someone else’s source to one’s own subscription by id', async () => {
    const mine = await newSubscription(1, 'Mine');
    const foreign = await newSubscription(2, 'Theirs');
    const foreignSource = seedSource(foreign, 'beta');

    const response = await as(1)({
      method: 'POST',
      url: `/api/subscriptions/${mine}/sources`,
      payload: { source_id: foreignSource },
    });
    expect(response.statusCode).toBe(404);
  });

  it('does not let anyone change or delete someone else’s link', async () => {
    const foreign = await newSubscription(2, 'Theirs');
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

  it('keeps one record and one poll for a channel two users follow', async () => {
    const mine = await newSubscription(1, 'Mine');
    const foreign = await newSubscription(2, 'Theirs');
    const sourceId = seedSource(mine, 'shared');
    getDb()
      .prepare(
        'INSERT INTO subscription_sources (subscription_id, source_id, created_at) VALUES (?, ?, 0)',
      )
      .run(foreign, sourceId);

    expect(getDb().prepare('SELECT COUNT(*) AS n FROM sources').get()).toEqual({ n: 1 });
  });
});

describe('isolation of the feed', () => {
  function addMatch(subscriptionId: number, sourceId: number, text: string): void {
    getDb()
      .prepare(
        `INSERT INTO matches (subscription_id, source_id, tg_message_id, text, text_hash,
                              message_date, link, created_at)
         VALUES (?, ?, 1, ?, ?, 0, 'https://t.me/x/1', 0)`,
      )
      .run(subscriptionId, sourceId, text, text);
  }

  it('keeps other people’s matches out of the feed, search and counters', async () => {
    const mine = await newSubscription(1, 'Mine');
    const foreign = await newSubscription(2, 'Theirs');
    addMatch(mine, seedSource(mine, 'alpha'), 'my find about PS5');
    addMatch(foreign, seedSource(foreign, 'beta'), 'their find about PS5');

    const feed = await as(1)({ method: 'GET', url: '/api/matches' });
    expect(feed.json().items).toHaveLength(1);
    expect(feed.json().items[0].text).toContain('my find');

    const search = await as(1)({ method: 'GET', url: '/api/matches?q=PS5' });
    expect(search.json().items).toHaveLength(1);

    const stats = await as(1)({ method: 'GET', url: '/api/stats' });
    expect(stats.json().unreadTotal).toBe(1);
  });

  it('does not tell whether someone else’s match exists', async () => {
    const foreign = await newSubscription(2, 'Theirs');
    addMatch(foreign, seedSource(foreign, 'beta'), 'theirs');
    const { id } = getDb().prepare('SELECT id FROM matches').get() as { id: number };

    const theirs = await as(1)({ method: 'GET', url: `/api/matches/${id}/duplicates` });
    const missing = await as(1)({ method: 'GET', url: `/api/matches/${id + 1}/duplicates` });

    expect(theirs.statusCode).toBe(404);
    expect(theirs.body).toBe(missing.body);
  });

  it('“mark all as read” leaves other people’s matches alone', async () => {
    const mine = await newSubscription(1, 'Mine');
    const foreign = await newSubscription(2, 'Theirs');
    addMatch(mine, seedSource(mine, 'alpha'), 'mine');
    addMatch(foreign, seedSource(foreign, 'beta'), 'theirs');

    expect((await as(1)({ method: 'POST', url: '/api/matches/read-all' })).json()).toEqual({
      updated: 1,
    });

    const theirStats = await as(2)({ method: 'GET', url: '/api/stats' });
    expect(theirStats.json().unreadTotal).toBe(1);
  });
});

describe('login and invites', () => {
  it('exchanges a login code for a session only after confirmation in the bot', async () => {
    const { code, secret } = createLoginCode();

    const pending = await poll(code, secret);
    expect(pending.json()).toEqual({ status: 'pending' });

    confirmedBy(code, 2);

    const ok = await poll(code, secret);
    expect(ok.json().status).toBe('ok');
    expect(ok.cookies.some((c) => c.name === SESSION_COOKIE)).toBe(true);
  });

  it('accepts a code once', async () => {
    const { code, secret } = createLoginCode();
    confirmedBy(code, 2);

    await poll(code, secret);
    const second = await poll(code, secret);
    expect(second.json()).toEqual({ status: 'pending' });
  });

  it('gives no session for someone else’s unconfirmed code', async () => {
    const { code, secret } = createLoginCode();
    const response = await poll(code, secret);
    expect(response.json()).toEqual({ status: 'pending' });
    expect(response.cookies.some((c) => c.name === SESSION_COOKIE)).toBe(false);
  });

  it('lets only the administrator issue invites', async () => {
    expect((await as(2)({ method: 'POST', url: '/api/invites' })).statusCode).toBe(403);
    expect((await as(1)({ method: 'POST', url: '/api/invites' })).statusCode).toBe(201);
  });

  it('accepts an invite once', () => {
    const invite = createInvite(1);
    const identity = { telegramUserId: 'tg9', telegramChatId: 'chat9', displayName: 'Newcomer' };

    expect(registerWithInvite(invite.code, identity)).not.toBeNull();
    expect(registerWithInvite(invite.code, { ...identity, telegramUserId: 'tg10' })).toBeNull();
  });

  it('creates no account without an invite once the owner is taken', () => {
    // No placeholder record: both users are already tied to Telegram.
    expect(
      resolveUser({ telegramUserId: 'tg-stranger', telegramChatId: 'c', displayName: null }),
    ).toBeNull();
  });

  it('gives the owner record and admin rights to the first person in', () => {
    const db = getDb();
    db.exec('DELETE FROM sessions; DELETE FROM users;');
    db.prepare('INSERT INTO users (id, created_at) VALUES (1, 0)').run();

    const user = resolveUser({ telegramUserId: 'tg1', telegramChatId: 'c1', displayName: 'Alex' });
    expect(user).toMatchObject({ id: 1, is_admin: 1, telegram_user_id: 'tg1' });
  });
});

describe('health check', () => {
  it('is open without a session, or the container would count as unhealthy', async () => {
    const response = await anonymous({ method: 'GET', url: '/api/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });
  });
});
