import { getConfig } from './config.js';
import { getDb } from './db/index.js';
import { buildApp } from './app.js';
import { hasSession } from './telegram/client.js';
import { startScheduler } from './poller/scheduler.js';
import { startDigestLoop } from './notify/digest.js';
import { startRetentionLoop } from './maintenance/retention.js';
import { startBot } from './notify/bot.js';

async function main(): Promise<void> {
  const config = getConfig();
  getDb();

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
}

main().catch((error: Error) => {
  console.error(`\n${error.message}\n`);
  process.exit(1);
});
