import type { FastifyInstance, FastifyRequest } from 'fastify';
import { SESSION_COOKIE, userForToken } from './session.js';
import type { UserRow } from '../db/types.js';
import { ApiError } from '../i18n/api.js';
import { EXPORT_PREFIX } from '../routes/export.js';

declare module 'fastify' {
  interface FastifyRequest {
    user?: UserRow;
  }
}

/** Paths that need no session: signing in itself and the health check. */
const PUBLIC_API = new Set([
  '/api/health',
  '/api/auth/login-code',
  '/api/auth/poll',
  '/api/auth/me',
  '/api/auth/logout',
]);

/**
 * Checks the session on every /api/* request.
 *
 * Open paths are listed one by one rather than by prefix: a new route is closed
 * by default, which is the right side to err on.
 */
export function registerAuth(app: FastifyInstance): void {
  app.addHook('preHandler', async (request) => {
    const url = request.url.split('?')[0] ?? '';
    if (!url.startsWith('/api/')) return;

    // The export API has no sessions: it has its own token, checked by its
    // plugin. This is the only exception to the list above, limited to one
    // prefix. The path is checked both as received and with `..` collapsed, so
    // that an address like `/api/export/v1/../subscriptions` cannot skip the
    // session check even if the router ever starts resolving it.
    if (url.startsWith(EXPORT_PREFIX) && normalizedPath(request.url).startsWith(EXPORT_PREFIX))
      return;

    request.user = userForToken(request.cookies[SESSION_COOKIE]) ?? undefined;

    if (PUBLIC_API.has(url)) return;
    if (!request.user) {
      throw new ApiError(401, (t) => t.signInRequired);
    }
  });
}

/** The path with `.` and `..` collapsed, as a browser or the WHATWG parser reads it. */
function normalizedPath(rawUrl: string): string {
  try {
    return new URL(rawUrl, 'http://localhost').pathname;
  } catch {
    return '';
  }
}

/** The user of the request. Call it only behind a protected route. */
export function currentUser(request: FastifyRequest): UserRow {
  if (!request.user) throw new Error('Route reached without a session check');
  return request.user;
}

export function requireAdmin(request: FastifyRequest): UserRow {
  const user = currentUser(request);
  if (!user.is_admin) throw new ApiError(403, (t) => t.forbidden);
  return user;
}
