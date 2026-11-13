import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ZodError } from 'zod';
import { repoRoot } from './config.js';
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
  const app = Fastify({ logger: false });
  // credentials нужен, чтобы браузер отправлял сессионную куку.
  await app.register(cors, { origin: true, credentials: true });
  await app.register(cookie);
  registerAuth(app);

  app.setErrorHandler((error: unknown, _request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({ error: 'Некорректные данные', issues: error.issues });
    }
    const status = (error as { statusCode?: number }).statusCode;
    const message = error instanceof Error ? error.message : String(error);
    if (status && status >= 400 && status < 500) {
      return reply.code(status).send({ error: message });
    }
    console.error('[api]', message);
    return reply.code(500).send({ error: message });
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
