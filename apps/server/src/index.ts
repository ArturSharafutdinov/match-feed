import { getConfig } from './config.js';
import { closeDb, getDb } from './db/index.js';
import { buildApp } from './app.js';
import { disconnectClient, hasSession } from './telegram/client.js';
import { startScheduler, stopScheduler } from './poller/scheduler.js';
import { startDigestLoop, stopDigestLoop } from './notify/digest.js';
import { startRetentionLoop } from './maintenance/retention.js';
import { closeEventStreams } from './routes/events.js';
import { startBot, stopBot } from './notify/bot.js';
import { ownershipWarning } from './auth/users.js';

async function main(): Promise<void> {
  const config = getConfig();
  getDb();

  const warning = ownershipWarning();
  if (warning) console.warn(`[auth] ${warning}`);

  const app = await buildApp();
  await app.listen({ port: config.PORT, host: config.HOST });
  console.log(`[api] http://${config.HOST}:${config.PORT}`);

  if (hasSession()) {
    startScheduler();
    startDigestLoop();
    startRetentionLoop();
    console.log('[poller] запущен');
    // Бот только доставляет уведомления; без токена приложение работает как есть.
    startBot();
  } else {
    // Приложением можно пользоваться и без сессии — настроить группы поиска,
    // а опрос включится после `pnpm tg:login` и перезапуска.
    console.warn('[poller] нет сессии Telegram, опрос не запущен — выполните `pnpm tg:login`');
  }

  installShutdown(app);
}

/**
 * Корректное завершение по сигналу от Docker.
 *
 * Порядок важен: сначала останавливаем всё, что ходит в базу, и только потом
 * закрываем её. Иначе better-sqlite3 разрушает свои объекты после уничтожения
 * окружения Node и роняет процесс с утверждением в нативном коде.
 */
/** Столько ждём закрытия соединений, прежде чем завершиться принудительно. */
const SHUTDOWN_TIMEOUT_MS = 5000;

function withTimeout(work: Promise<unknown>, ms: number): Promise<unknown> {
  return Promise.race([
    work,
    new Promise((resolve) => setTimeout(resolve, ms).unref()),
  ]);
}

function installShutdown(app: Awaited<ReturnType<typeof buildApp>>): void {
  let stopping = false;

  const shutdown = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    console.log(`[app] остановка по ${signal}`);

    stopScheduler();
    stopDigestLoop();
    // Открытые SSE-соединения не закончатся сами, а app.close() их дожидается.
    closeEventStreams();

    try {
      // Долгий опрос у бота и соединение с Telegram могут закрываться десятки
      // секунд. Ждать их дольше отведённого нет смысла: база к этому моменту
      // уже никем не используется, а Docker всё равно прибьёт процесс.
      await withTimeout(
        Promise.all([stopBot(), app.close(), disconnectClient()]),
        SHUTDOWN_TIMEOUT_MS,
      );
    } catch (error) {
      console.error('[app] ошибка при остановке:', (error as Error).message);
    } finally {
      closeDb();
      process.exit(0);
    }
  };

  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => void shutdown(signal));
  }
}

main().catch((error: Error) => {
  console.error(`\n${error.message}\n`);
  process.exit(1);
});
