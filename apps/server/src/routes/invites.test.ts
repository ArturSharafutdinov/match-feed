import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { getDb } from '../db/index.js';
import { createSession, SESSION_COOKIE } from '../auth/session.js';
import { getConfig } from '../config.js';

let app: FastifyInstance;
let cookie: string;

const as = (options: { method: 'GET' | 'POST'; url: string }) =>
  app.inject({ ...options, headers: { cookie: `${SESSION_COOKIE}=${cookie}` } });

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});
afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  const db = getDb();
  db.exec('DELETE FROM invites; DELETE FROM sessions; DELETE FROM users;');
  db.prepare(
    'INSERT INTO users (id, telegram_user_id, telegram_chat_id, is_admin, created_at) VALUES (1, ?, ?, 1, 0)',
  ).run('tg1', 'chat1');
  cookie = createSession(1);
});

describe('приглашения', () => {
  it('ссылка приходит и при создании, и в списке', async () => {
    // Регрессия: раньше link добавлял только POST, а страница сразу
    // перезапрашивала список — ссылка не показывалась никогда.
    const created = (await as({ method: 'POST', url: '/api/invites' })).json();
    const listed = (await as({ method: 'GET', url: '/api/invites' })).json().invites;

    expect(listed).toHaveLength(1);
    expect(listed[0].code).toBe(created.code);
    expect(listed[0]).toHaveProperty('link');
    expect(listed[0].link).toBe(created.link);
  });

  it('ссылка собирается из имени бота, когда оно задано', async () => {
    const bot = getConfig().TG_BOT_USERNAME;
    const { code, link } = (await as({ method: 'POST', url: '/api/invites' })).json();

    if (bot) expect(link).toBe(`https://t.me/${bot}?start=${code}`);
    else expect(link).toBeNull();
  });
});
