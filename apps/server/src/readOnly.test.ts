import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env.READ_ONLY = 'true';
});

const { buildApp } = await import('./app.js');
const { getDb } = await import('./db/index.js');
const { createSession, SESSION_COOKIE } = await import('./auth/session.js');

let app: FastifyInstance;
let session: string;
beforeAll(async () => {
  app = await buildApp();
  getDb().exec(
    "DELETE FROM users; INSERT INTO users (id, telegram_user_id, created_at) VALUES (9, '9', 0)",
  );
  session = createSession(9);
});

const request = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
  app.inject({ method, url, payload, cookies: { [SESSION_COOKIE]: session } });

describe('a read-only instance', () => {
  it('can be read, and says what it is', async () => {
    const me = await request('GET', '/api/auth/me');

    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ readOnly: true });
  });

  it('refuses changes, including the request for a sign-in code', async () => {
    const created = await request('POST', '/api/subscriptions', { name: 'Spam' });
    const code = await app.inject({ method: 'POST', url: '/api/auth/login-code' });

    expect(created.statusCode).toBe(403);
    expect(created.json()).toMatchObject({ code: 'demo' });
    expect(code.statusCode).toBe(403);
    expect((await request('GET', '/api/subscriptions')).json()).toEqual([]);
  });

  it('accepts a language switch without saving it to the shared account', async () => {
    const response = await request('PUT', '/api/me/locale', { locale: 'ru' });

    expect(response.statusCode).toBe(204);
    expect((await request('GET', '/api/auth/me')).json().locale).not.toBe('ru');
  });
});
