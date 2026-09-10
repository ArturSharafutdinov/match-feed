import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ZodError } from 'zod';
import { repoRoot } from './config.js';
import { searchGroupRoutes } from './routes/searchGroups.js';
import { sourceRoutes } from './routes/sources.js';
import { keywordRoutes } from './routes/keywords.js';
import { matchRoutes } from './routes/matches.js';
import { eventRoutes } from './routes/events.js';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(cors, { origin: true });

  app.setErrorHandler((error: unknown, _request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({ error: 'Некорректные данные', issues: error.issues });
    }
    const message = error instanceof Error ? error.message : String(error);
    console.error('[api]', message);
    return reply.code(500).send({ error: message });
  });

  await app.register(searchGroupRoutes);
  await app.register(sourceRoutes);
  await app.register(keywordRoutes);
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
