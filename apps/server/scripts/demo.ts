/**
 * A throwaway instance filled with made-up data, to look around without a
 * Telegram account: run `pnpm demo` and open the printed address.
 *
 * It never talks to Telegram: no poller and no bot are started. It listens on
 * this computer only, keeps its data in `data/demo.db` and recreates that file
 * on every start.
 */
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const port = process.env.DEMO_PORT ?? '3999';
const address = `http://localhost:${port}`;

// Set before the first import of the app: the config is read on import, and every
// setting must be given here so that nothing comes from a real `.env`.
Object.assign(process.env, {
  TG_API_ID: '1',
  TG_API_HASH: 'demo',
  // Not a session: it only keeps the “no session” banner away. The library
  // rejects it before it opens a connection.
  TG_SESSION: 'demo',
  TG_BOT_TOKEN: '',
  TG_BOT_USERNAME: '',
  OWNER_TELEGRAM_ID: '',
  TRUST_PROXY: 'off',
  APP_URL: address,
  HOST: '127.0.0.1',
  PORT: port,
  DB_PATH: './data/demo.db',
});

const { dbPath } = await import('../src/config.js');
for (const suffix of ['', '-wal', '-shm']) rmSync(dbPath() + suffix, { force: true });

const { buildApp } = await import('../src/app.js');
const { createSession, SESSION_COOKIE } = await import('../src/auth/session.js');
const { seed } = await import('./demoData.js');

const ownerId = seed();
const app = await buildApp();

// Signs the visitor in as the demo owner. This route exists in this script only.
app.get('/demo', (_request, reply) =>
  reply
    .setCookie(SESSION_COOKIE, createSession(ownerId), {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
    })
    .redirect('/'),
);

await app.listen({ port: Number(port), host: '127.0.0.1' });

const built = resolve(import.meta.dirname, '../../web/dist/index.html');
console.log(
  existsSync(built)
    ? `Demo is running. Open ${address}/demo (database: ${dbPath()}). Press Ctrl+C to stop.`
    : 'The web app is not built: run `pnpm demo` from the repository root.',
);
