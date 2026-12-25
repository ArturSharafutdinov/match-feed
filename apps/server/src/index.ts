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
    console.log('[poller] started');
    // The bot only delivers notifications; without a token the app works without it.
    startBot();
  } else {
    // The server still starts, so that it can be deployed and checked first. The
    // bot, and with it signing in, needs the session: run `pnpm tg:login`, restart.
    console.warn('[poller] no Telegram session, polling is off: run `pnpm tg:login`');
  }

  installShutdown(app);
}

/** How long to wait for connections to close before exiting anyway. */
const SHUTDOWN_TIMEOUT_MS = 5000;

function withTimeout(work: Promise<unknown>, ms: number): Promise<unknown> {
  return Promise.race([work, new Promise((resolve) => setTimeout(resolve, ms).unref())]);
}

/**
 * Graceful shutdown on a signal, such as the one Docker sends.
 *
 * The order matters: first stop everything that touches the database, then close
 * it. Otherwise better-sqlite3 tears its objects down after the Node environment
 * is gone and the process dies on a native assertion.
 */
function installShutdown(app: Awaited<ReturnType<typeof buildApp>>): void {
  let stopping = false;

  const shutdown = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    console.log(`[app] stopping on ${signal}`);

    stopScheduler();
    stopDigestLoop();
    // Open SSE connections never end by themselves, and app.close() waits for them.
    closeEventStreams();

    try {
      // The bot’s long poll and the Telegram connection can take tens of seconds
      // to close. Waiting longer is pointless: nothing uses the database any
      // more, and Docker would kill the process regardless.
      await withTimeout(
        Promise.all([stopBot(), app.close(), disconnectClient()]),
        SHUTDOWN_TIMEOUT_MS,
      );
    } catch (error) {
      console.error('[app] shutdown failed:', (error as Error).message);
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
