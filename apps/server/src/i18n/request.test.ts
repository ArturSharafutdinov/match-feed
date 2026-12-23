import { beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { createSession, SESSION_COOKIE } from '../auth/session.js';
import { localeOfUser, resolveUser, setUserLocale } from '../auth/users.js';
import { getDb } from '../db/index.js';
import { encodeError } from './errors.js';

let app: FastifyInstance;
let cookie: string;

beforeAll(async () => {
  app = await buildApp();
  getDb().exec('DELETE FROM users');
  getDb().prepare('INSERT INTO users (id, created_at) VALUES (1, 0)').run();
  resolveUser({
    telegramUserId: '100',
    telegramChatId: '100',
    displayName: null,
    languageCode: 'ru',
  });
  cookie = `${SESSION_COOKIE}=${createSession(1)}`;

  getDb()
    .prepare("INSERT INTO subscriptions (id, user_id, name, created_at) VALUES (1, 1, 'a', 0)")
    .run();
  getDb()
    .prepare(
      "INSERT INTO sources (id, input, username, last_error, created_at) VALUES (1, 'x', 'x', ?, 0)",
    )
    .run(encodeError('channel_private'));
  getDb()
    .prepare(
      'INSERT INTO subscription_sources (subscription_id, source_id, created_at) VALUES (1, 1, 0)',
    )
    .run();
});

const sourceError = async (headers: Record<string, string> = {}): Promise<string> => {
  const response = await app.inject({
    method: 'GET',
    url: '/api/subscriptions/1/sources',
    headers: { cookie, ...headers },
  });
  return response.json()[0].last_error as string;
};

describe('language of a request', () => {
  it('adopts the language of the Telegram client once', () => {
    expect(localeOfUser(1)).toBe('ru');
    resolveUser({
      telegramUserId: '100',
      telegramChatId: '100',
      displayName: null,
      languageCode: 'de',
    });
    expect(localeOfUser(1)).toBe('ru');
  });

  it('renders stored errors in the account language, and the header wins', async () => {
    expect(await sourceError()).toBe('Группа или канал закрыты для аккаунта парсера.');
    expect(await sourceError({ 'x-locale': 'en' })).toBe(
      'The group or channel is closed to the reader account.',
    );
  });

  it('follows a new choice', async () => {
    setUserLocale(1, 'en');
    expect(await sourceError()).toBe('The group or channel is closed to the reader account.');
  });

  it('saves the choice made in the web app', async () => {
    const response = await app.inject({
      method: 'PUT',
      url: '/api/me/locale',
      headers: { cookie },
      payload: { locale: 'ru' },
    });
    expect(response.statusCode).toBe(204);
    expect(localeOfUser(1)).toBe('ru');
  });
});
