import Fastify, { type FastifyInstance } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ZodError } from 'zod';
import { repoRoot, trustedProxies } from './config.js';
import { registerSecurityHeaders } from './securityHeaders.js';
import { registerRequestLocale } from './i18n/request.js';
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

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, trustProxy: trustedProxies() });
  // No CORS on purpose: the web app is same-origin both in production and in
  // development (Vite proxies /api), and export consumers are server-side.
  await registerSecurityHeaders(app);
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_request, context) =>
      Object.assign(
        new Error(`Слишком много запросов, повторите через ${Math.ceil(context.ttl / 1000)} с`),
        { statusCode: context.statusCode },
      ),
  });
  await app.register(cookie);
  registerAuth(app);
  registerRequestLocale(app);

  app.setErrorHandler((error: unknown, request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({ error: 'Некорректные данные', issues: error.issues });
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.code(status).send({ error: (error as Error).message });
    }
    // Internal messages can name files, queries or library internals: log only.
    console.error('[api]', request.method, request.routeOptions.url, error);
    return reply.code(500).send({ error: 'Внутренняя ошибка сервера' });
  });

  await app.register(authRoutes);
  await app.register(subscriptionRoutes);
  await app.register(sourceRoutes);
  await app.register(sourceSetRoutes);
  await app.register(keywordRoutes);
  await app.register(memberRoutes);
  await app.register(consumerRoutes);
  await app.register(exportRoutes);
  await app.register(matchRoutes);
  await app.register(eventRoutes);

  await serveWebApp(app);

  return app;
}

/**
 * Отдаёт собранный фронт с того же порта, что и API.
 *
 * Нужно для запуска в контейнере: один процесс, один порт, никакого CORS и
 * прокси. В разработке каталога сборки нет — там фронт отдаёт Vite, и этот
 * блок просто не подключается.
 */
async function serveWebApp(app: FastifyInstance): Promise<void> {
  const root = resolve(repoRoot, 'apps/web/dist');
  if (!existsSync(root)) return;

  await app.register(fastifyStatic, { root, wildcard: false });

  app.setNotFoundHandler((request, reply) => {
    // Маршруты приложения обрабатывает роутер в браузере, поэтому на всё, что
    // не API и не файл, отдаём index.html. Иначе перезагрузка страницы группы
    // поиска давала бы 404.
    if (request.url.startsWith('/api/')) {
      return reply.code(404).send({ error: 'Не найдено' });
    }
    return reply.sendFile('index.html');
  });
}
