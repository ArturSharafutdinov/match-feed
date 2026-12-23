import type { FastifyInstance, FastifyRequest } from 'fastify';
import { SESSION_COOKIE, userForToken } from './session.js';
import type { UserRow } from '../db/types.js';
import { EXPORT_PREFIX } from '../routes/export.js';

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

    // Выдача данных потребителям не знает про сессии: там свой токен, и
    // проверяет его сам плагин. Это единственное исключение из перечисления
    // выше, и оно ограничено одним префиксом. Путь проверяется и как пришёл, и
    // после схлопывания `..`: адрес вроде `/api/export/v1/../subscriptions`
    // не должен обойти вход, даже если роутер когда-нибудь начнёт его сводить.
    if (url.startsWith(EXPORT_PREFIX) && normalizedPath(request.url).startsWith(EXPORT_PREFIX))
      return;

    request.user = userForToken(request.cookies[SESSION_COOKIE]) ?? undefined;

    if (PUBLIC_API.has(url)) return;
    if (!request.user) {
      return reply.code(401).send({ error: 'Требуется вход' });
    }
  });
}

/** Путь после схлопывания `.` и `..`, как его читает браузер и WHATWG-парсер. */
function normalizedPath(rawUrl: string): string {
  try {
    return new URL(rawUrl, 'http://localhost').pathname;
  } catch {
    return '';
  }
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
