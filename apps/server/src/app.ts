import { refuseChanges } from './readOnly.js';
import Fastify, { type FastifyInstance } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ZodError } from 'zod';
import { repoRoot, trustedProxies, exportEnabled, getConfig } from './config.js';
import { registerSecurityHeaders } from './securityHeaders.js';
import { registerRequestLocale } from './i18n/request.js';
import { ApiError, apiText } from './i18n/api.js';
import { registerAuth } from './auth/plugin.js';
import { authRoutes } from './routes/auth.js';
import { subscriptionRoutes } from './routes/subscriptions.js';
import { sourceRoutes } from './routes/sources.js';
import { sourceSetRoutes } from './routes/sourceSets.js';
import { keywordRoutes } from './routes/keywords.js';
import { memberRoutes } from './routes/members.js';
import { consumerRoutes } from './routes/consumers.js';
import { exportRoutes } from './routes/export.js';
import { matchRoutes } from './routes/matches.js';
import { eventRoutes } from './routes/events.js';

export async function buildApp(
  beforeRoutes?: (app: FastifyInstance) => void,
): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, trustProxy: trustedProxies() });
  // No CORS on purpose: the web app is same-origin both in production and in
  // development (Vite proxies /api), and export consumers are server-side.
  await registerSecurityHeaders(app);
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_request, context) => {
      const seconds = Math.ceil(context.ttl / 1000);
      return new ApiError(context.statusCode, (t) => t.tooManyRequests(seconds));
    },
  });
  await app.register(cookie);
  registerAuth(app);
  registerRequestLocale(app);
  if (getConfig().READ_ONLY) refuseChanges(app);
  beforeRoutes?.(app);

  app.setErrorHandler((error: unknown, request, reply) => {
    const text = apiText[request.locale];
    if (error instanceof ApiError) {
      return reply.code(error.statusCode).send({ error: error.render(request.locale) });
    }
    if (error instanceof ZodError) {
      return reply.code(400).send({ error: text.invalidData, issues: error.issues });
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.code(status).send({ error: (error as Error).message });
    }
    // Internal messages can name files, queries or library internals: log only.
    console.error('[api]', request.method, request.routeOptions.url, error);
    return reply.code(500).send({ error: text.internalError });
  });

  await app.register(authRoutes);
  await app.register(subscriptionRoutes);
  await app.register(sourceRoutes);
  await app.register(sourceSetRoutes);
  await app.register(keywordRoutes);
  await app.register(memberRoutes);
  if (exportEnabled()) {
    await app.register(consumerRoutes);
    await app.register(exportRoutes);
  }
  await app.register(matchRoutes);
  await app.register(eventRoutes);

  await serveWebApp(app);

  return app;
}

/**
 * Serves the built web app from the same port as the API.
 *
 * A container then needs one process and one port, with no CORS or proxy between
 * the two. In development there is no build and Vite serves the web app.
 */
async function serveWebApp(app: FastifyInstance): Promise<void> {
  const root = resolve(repoRoot, 'apps/web/dist');
  if (!existsSync(root)) return;

  await app.register(fastifyStatic, { root, wildcard: false });

  app.setNotFoundHandler((request, reply) => {
    // The router in the browser handles application paths, so anything that is
    // neither the API nor a file gets index.html. Otherwise reloading a page
    // such as a subscription would give a 404.
    if (request.url.startsWith('/api/')) {
      return reply.code(404).send({ error: apiText[request.locale].notFound });
    }
    return reply.sendFile('index.html');
  });
}
