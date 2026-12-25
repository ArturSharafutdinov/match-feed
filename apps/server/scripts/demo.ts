/**
 * A throwaway instance filled with made-up data, to look around without a
 * Telegram account: run `pnpm demo` and open the printed address.
 *
 * It never talks to Telegram: no poller and no bot are started. It keeps its data
 * in `data/demo.db` and recreates that file on every start.
 *
 * With `DEMO_URL` set it serves a public demo instead: it listens on every
 * interface, signs any visitor in, refuses changes and exits after a day, to be
 * restarted with fresh data (see docker-compose.demo.yml).
 */
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const publicUrl = process.env.DEMO_URL ?? '';
const port = process.env.DEMO_PORT ?? (publicUrl ? '3001' : '3999');
const host = publicUrl ? '0.0.0.0' : '127.0.0.1';
const address = publicUrl || `http://localhost:${port}`;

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
  EXPORT_API: '',
  READ_ONLY: publicUrl ? 'true' : '',
  TRUST_PROXY: publicUrl ? '' : 'off',
  APP_URL: address,
  HOST: host,
  PORT: port,
  DB_PATH: './data/demo.db',
});

const { dbPath, isHttps } = await import('../src/config.js');
for (const suffix of ['', '-wal', '-shm']) rmSync(dbPath() + suffix, { force: true });

const { buildApp } = await import('../src/app.js');
const { createSession, SESSION_COOKIE } = await import('../src/auth/session.js');
const { seed } = await import('./demoData.js');

const ownerId = seed();
const cookie = { httpOnly: true, sameSite: 'lax', path: '/', secure: isHttps() } as const;
// One session for all visitors of a public demo: nothing can be changed with it,
// and a session per visit would only grow the database.
const shared = publicUrl ? createSession(ownerId) : '';

const app = await buildApp((app) => {
  if (!publicUrl) return;
  app.addHook('onRequest', async (request, reply) => {
    const page = request.headers.accept?.includes('text/html');
    if (page && request.cookies[SESSION_COOKIE] !== shared) {
      reply.setCookie(SESSION_COOKIE, shared, cookie);
      // For this very request too, or the first page would load signed out.
      request.cookies[SESSION_COOKIE] = shared;
    }
  });
});

// Signs the visitor in as the demo owner. This route exists in this script only.
app.get('/demo', (_request, reply) =>
  reply.setCookie(SESSION_COOKIE, shared || createSession(ownerId), cookie).redirect('/'),
);

await app.listen({ port: Number(port), host });

if (publicUrl) {
  // Posts are dated from the moment of seeding, so an old instance looks dead.
  // Not `app.close()`: it waits for the event streams of open tabs, and the
  // database is thrown away at the next start anyway.
  setTimeout(() => process.exit(0), 24 * 60 * 60 * 1000).unref();
}

const built = resolve(import.meta.dirname, '../../web/dist/index.html');
console.log(
  existsSync(built)
    ? `Demo is running. Open ${address}/demo (database: ${dbPath()}). Press Ctrl+C to stop.`
    : 'The web app is not built: run `pnpm demo` from the repository root.',
);
