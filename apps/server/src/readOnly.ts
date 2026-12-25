import type { FastifyInstance } from 'fastify';
import { apiText } from './i18n/api.js';

/**
 * A public demo is shared by every visitor, so what one of them typed would be
 * shown to the next: every change is refused.
 *
 * Register after the request locale, which the refusal is written in.
 */
export function refuseChanges(app: FastifyInstance): void {
  app.addHook('onRequest', async (request, reply) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return;
    // The page itself switches language; only saving the choice to the shared
    // account is skipped, quietly.
    if (request.routeOptions.url === '/api/me/locale') return reply.code(204).send();
    return reply.code(403).send({ error: apiText[request.locale].demoReadOnly, code: 'demo' });
  });
}
