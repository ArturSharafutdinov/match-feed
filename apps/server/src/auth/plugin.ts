import type { FastifyInstance, FastifyRequest } from 'fastify';
import { SESSION_COOKIE, userForToken } from './session.js';
import type { UserRow } from '../db/types.js';

declare module 'fastify' {
  interface FastifyRequest {
    user?: UserRow;
  }
}

/** Пути, доступные без сессии: сам вход и отдача статики. */
const PUBLIC_API = new Set([
  '/api/health',
  '/api/auth/login-code',
  '/api/auth/poll',
  '/api/auth/me',
  '/api/auth/logout',
]);

/**
 * Проверка сессии для всех /api/*.
 *
 * Список открытых путей задан явным перечислением, а не префиксом: при
 * добавлении нового роута он по умолчанию окажется закрытым, и это правильная
 * сторона для ошибки.
 */
export function registerAuth(app: FastifyInstance): void {
  app.addHook('preHandler', async (request, reply) => {
    const url = request.url.split('?')[0] ?? '';
    if (!url.startsWith('/api/')) return;

    request.user = userForToken(request.cookies[SESSION_COOKIE]) ?? undefined;

    if (PUBLIC_API.has(url)) return;
    if (!request.user) {
      return reply.code(401).send({ error: 'Требуется вход' });
    }
  });
}

/** Пользователь запроса. Вызывается только под защищённым роутом. */
export function currentUser(request: FastifyRequest): UserRow {
  if (!request.user) throw new Error('Роут вызван без проверки сессии');
  return request.user;
}

export function requireAdmin(request: FastifyRequest): UserRow {
  const user = currentUser(request);
  if (!user.is_admin) {
    const error = new Error('Недостаточно прав') as Error & { statusCode?: number };
    error.statusCode = 403;
    throw error;
  }
  return user;
}
