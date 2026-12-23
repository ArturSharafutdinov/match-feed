import type { FastifyInstance } from 'fastify';
import { subscribe } from '../notify/feed.js';
import { currentUser } from '../auth/plugin.js';

/**
 * The live feed of the web app: an open connection that receives events. The web
 * app reloads data over REST anyway, so an event is only a signal.
 */
/**
 * Open SSE connections.
 *
 * They last indefinitely, so shutdown has to close them explicitly: otherwise
 * `app.close()` waits for them forever and Docker ends up killing the process.
 */
const openStreams = new Set<() => void>();

export function closeEventStreams(): void {
  for (const close of openStreams) close();
  openStreams.clear();
}

export async function eventRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/events', (request, reply) => {
    const user = currentUser(request);

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      // Turns off proxy buffering, which would deliver events in bursts.
      'X-Accel-Buffering': 'no',
    });
    reply.raw.write(': connected\n\n');

    const unsubscribe = subscribe(({ userId, event }) => {
      // An event without a user is system-wide (the FLOOD_WAIT pause); others go
      // only to the user they concern.
      if (userId !== null && userId !== user.id) return;
      reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
    });

    // A comment ping keeps the proxy and the browser from timing the connection out.
    const heartbeat = setInterval(() => reply.raw.write(': ping\n\n'), 25_000);

    const cleanup = () => {
      clearInterval(heartbeat);
      unsubscribe();
      openStreams.delete(cleanup);
    };

    const close = () => {
      cleanup();
      reply.raw.end();
    };
    openStreams.add(close);

    request.raw.on('close', cleanup);
  });
}
