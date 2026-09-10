import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { ZodError } from 'zod';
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

  return app;
}
