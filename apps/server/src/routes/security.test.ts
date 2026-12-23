import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import {
  createLoginCode,
  confirmLogin,
  MAX_PENDING_LOGIN_CODES,
  requestLogin,
  createSession,
  SESSION_COOKIE,
} from '../auth/session.js';
import { getConfig } from '../config.js';
import { getDb } from '../db/index.js';
import { closeEventStreams } from './events.js';
import { LOGIN_CODE_LIMIT, POLL_LIMIT } from './auth.js';

const PUBLIC_PEER = '203.0.113.7';
const PROXY_PEER = '172.18.0.2';
const defaults = { APP_URL: 'http://localhost:3001', TRUST_PROXY: '' };

let app: FastifyInstance | null = null;

async function start(config: Partial<typeof defaults> = {}): Promise<FastifyInstance> {
  Object.assign(getConfig(), defaults, config);
  app = await buildApp();
  return app;
}

beforeEach(() => {
  getDb().exec('DELETE FROM login_codes; DELETE FROM sessions; DELETE FROM users;');
  getDb()
    .prepare("INSERT INTO users (id, telegram_user_id, created_at) VALUES (1, '101', 0)")
    .run();
});

afterEach(async () => {
  closeEventStreams();
  await app?.close();
  app = null;
  Object.assign(getConfig(), defaults);
  vi.restoreAllMocks();
});

const newCode = (target: FastifyInstance, remoteAddress = PUBLIC_PEER, forwardedFor?: string) =>
  target.inject({
    method: 'POST',
    url: '/api/auth/login-code',
    remoteAddress,
    headers: forwardedFor ? { 'x-forwarded-for': forwardedFor } : {},
  });

async function exhaustCodes(
  target: FastifyInstance,
  remoteAddress: string,
  forwardedFor?: string,
): Promise<void> {
  for (let i = 0; i < LOGIN_CODE_LIMIT.max; i++) {
    expect((await newCode(target, remoteAddress, forwardedFor)).statusCode).toBe(200);
  }
}

describe('login secret', () => {
  it('the right code without the secret of its browser gives no session', async () => {
    const target = await start();
    const { code, secret } = (await newCode(target)).json();
    requestLogin(code, 1);
    confirmLogin(code, 1);

    for (const headers of [{}, { 'x-login-secret': 'guess' }]) {
      const response = await target.inject({
        method: 'GET',
        url: `/api/auth/poll?code=${code}`,
        headers,
      });
      expect(response.json()).toEqual({ status: 'pending' });
      expect(response.cookies).toHaveLength(0);
    }

    const owner = await target.inject({
      method: 'GET',
      url: `/api/auth/poll?code=${code}`,
      headers: { 'x-login-secret': secret },
    });
    expect(owner.json().status).toBe('ok');
  });
});

describe('limits on the endpoints without a session', () => {
  it('limits new codes per address', async () => {
    const target = await start();
    await exhaustCodes(target, PUBLIC_PEER);

    const refused = await newCode(target);
    expect(refused.statusCode).toBe(429);
    expect(refused.json().error).toContain('Too many requests');
    expect((await newCode(target, '198.51.100.4')).statusCode).toBe(200);
  });

  it('leaves room for several tabs polling every 2 s, then refuses', async () => {
    const target = await start();
    const poll = () =>
      target.inject({
        method: 'GET',
        url: '/api/auth/poll?code=123456',
        remoteAddress: PUBLIC_PEER,
      });

    expect(POLL_LIMIT.max).toBeGreaterThanOrEqual(5 * (POLL_LIMIT.timeWindow / 2000));
    for (let i = 0; i < POLL_LIMIT.max; i++) expect((await poll()).statusCode).toBe(200);
    expect((await poll()).statusCode).toBe(429);
  });

  it('bounds the number of pending codes', async () => {
    const target = await start();
    for (let i = 0; i < MAX_PENDING_LOGIN_CODES; i++) createLoginCode();

    expect((await newCode(target)).statusCode).toBe(429);

    getDb().prepare('UPDATE login_codes SET expires_at = 0').run();
    expect((await newCode(target)).statusCode).toBe(200);
  });
});

describe('client address behind a proxy', () => {
  it('without https, X-Forwarded-For cannot be used to dodge the limit', async () => {
    const target = await start();
    await exhaustCodes(target, PROXY_PEER, '192.0.2.1');

    expect((await newCode(target, PROXY_PEER, '192.0.2.2')).statusCode).toBe(429);
  });

  it('with https, clients behind a private-network proxy are counted separately', async () => {
    const target = await start({ APP_URL: 'https://feed.example.com' });
    await exhaustCodes(target, PROXY_PEER, '192.0.2.1');

    expect((await newCode(target, PROXY_PEER, '192.0.2.1')).statusCode).toBe(429);
    expect((await newCode(target, PROXY_PEER, '192.0.2.2')).statusCode).toBe(200);
    // What the client put in front of the address the proxy appended is ignored.
    expect((await newCode(target, PROXY_PEER, '192.0.2.99, 192.0.2.1')).statusCode).toBe(429);
  });

  it('with https, a client connecting from a public address cannot set its own', async () => {
    const target = await start({ APP_URL: 'https://feed.example.com' });
    await exhaustCodes(target, PUBLIC_PEER, '192.0.2.1');

    expect((await newCode(target, PUBLIC_PEER, '192.0.2.2')).statusCode).toBe(429);
  });

  it('TRUST_PROXY=off overrides the default', async () => {
    const target = await start({ APP_URL: 'https://feed.example.com', TRUST_PROXY: 'off' });
    await exhaustCodes(target, PROXY_PEER, '192.0.2.1');

    expect((await newCode(target, PROXY_PEER, '192.0.2.2')).statusCode).toBe(429);
  });
});

describe('cross-origin requests', () => {
  it('are not granted access', async () => {
    const target = await start();
    const headers = { origin: 'https://evil.example' };

    const response = await target.inject({ method: 'GET', url: '/api/health', headers });
    const preflight = await target.inject({
      method: 'OPTIONS',
      url: '/api/subscriptions',
      headers: { ...headers, 'access-control-request-method': 'DELETE' },
    });

    for (const { headers: received } of [response, preflight]) {
      expect(received['access-control-allow-origin']).toBeUndefined();
      expect(received['access-control-allow-credentials']).toBeUndefined();
    }
  });
});

describe('internal errors', () => {
  it('are logged but not sent to the client', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const target = await start();
    target.get('/boom', async () => {
      throw new Error('SQLITE_ERROR: no such table: secret_table');
    });

    const response = await target.inject({ method: 'GET', url: '/boom' });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: 'Internal server error' });
    expect(String(log.mock.calls[0]?.at(-1))).toContain('secret_table');
  });
});

describe('security headers', () => {
  it('are set on responses', async () => {
    const target = await start();
    const { headers } = await target.inject({ method: 'GET', url: '/api/health' });

    expect(headers['content-security-policy']).toContain("default-src 'self'");
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['content-security-policy']).not.toContain('unsafe-');
    expect(headers['content-security-policy']).not.toContain('upgrade-insecure-requests');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['strict-transport-security']).toBeUndefined();
  });

  it('include HSTS when APP_URL is https', async () => {
    const target = await start({ APP_URL: 'https://feed.example.com' });
    const { headers } = await target.inject({ method: 'GET', url: '/api/health' });

    expect(headers['strict-transport-security']).toBe('max-age=31536000');
  });

  it('reach the event stream, which bypasses the usual reply', async () => {
    const target = await start();
    const address = await target.listen({ port: 0, host: '127.0.0.1' });
    const abort = new AbortController();

    const response = await fetch(`${address}/api/events`, {
      headers: { cookie: `${SESSION_COOKIE}=${createSession(1)}` },
      signal: abort.signal,
    });

    expect(response.headers.get('content-type')).toBe('text/event-stream');
    expect(response.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    abort.abort();
  });
});

describe('the session check', () => {
  // The router decodes `%61` to `a` before matching, so the check must look at the
  // route that matched and not at the address as it was sent.
  it('covers a protected route however its address is spelled', async () => {
    const target = await start();

    for (const url of [
      '/%61pi/subscriptions',
      '/api/%73ubscriptions',
      '/%61pi/matches/1/duplicates',
    ]) {
      const response = await target.inject({ method: 'GET', url });
      expect(response.statusCode, url).toBe(401);
    }
  });
});
