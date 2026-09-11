import type { FastifyInstance } from 'fastify';
import { subscribe } from '../notify/feed.js';
import { currentUser } from '../auth/plugin.js';

/**
 * Живая лента для фронта. Держим соединение открытым и шлём события;
 * данные фронт всё равно перезапрашивает через REST, событие — лишь сигнал.
 */
/**
 * Открытые SSE-соединения.
 *
 * Они держатся сколь угодно долго, поэтому при остановке приложения их нужно
 * закрыть явно: иначе `app.close()` ждёт их вечно, и Docker в итоге убивает
 * процесс принудительно.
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
      // Отключаем буферизацию прокси, иначе события копятся и приходят пачкой.
      'X-Accel-Buffering': 'no',
    });
    reply.raw.write(': connected\n\n');

    const unsubscribe = subscribe(({ userId, event }) => {
      // Событие без адресата общесистемное (пауза после FLOOD_WAIT), остальные
      // уходят только владельцу соответствующей группы поиска.
      if (userId !== null && userId !== user.id) return;
      reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
    });

    // Комментарий-пинг не даёт прокси и браузеру закрыть соединение по таймауту.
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
