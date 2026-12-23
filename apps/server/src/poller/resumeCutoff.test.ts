import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const posts = vi.hoisted(() => ({ list: [] as unknown[] }));

vi.mock('../telegram/fetch.js', () => ({
  INITIAL_SCAN: 50,
  MAX_PER_TICK: 200,
  fetchNewPosts: async () => ({ posts: posts.list, lastId: 0, hasMore: false }),
  fetchRecentPosts: async () => posts.list,
}));

vi.mock('../notify/dispatch.js', () => ({ dispatchMatch: () => {} }));

const { buildApp } = await import('../app.js');
const { getDb } = await import('../db/index.js');
const { processSource } = await import('./processSource.js');
const { createSession, SESSION_COOKIE } = await import('../auth/session.js');
import type { FastifyInstance } from 'fastify';
import type { SourceRow } from '../db/types.js';

let app: FastifyInstance;
let cookie: string;

const post = (messageId: number, text: string, date: number) => ({
  messageId,
  text,
  date,
  link: `https://t.me/alpha/${messageId}`,
  senderTitle: null,
  hasMedia: false,
  topicId: null,
});

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});
afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  getDb().exec(
    'DELETE FROM matches; DELETE FROM keywords; DELETE FROM subscription_sources; DELETE FROM sources; DELETE FROM subscriptions; DELETE FROM sessions; DELETE FROM users;',
  );
  getDb()
    .prepare(
      'INSERT INTO users (id, telegram_user_id, telegram_chat_id, created_at) VALUES (1, ?, ?, 0)',
    )
    .run('tg1', 'chat1');
  cookie = createSession(1);
  posts.list = [];
});

/** A subscription with one source and the keyword “ps5”. */
async function seed(): Promise<{ id: number; source: SourceRow }> {
  const created = await app.inject({
    method: 'POST',
    url: '/api/subscriptions',
    payload: { name: 'Gaming console' },
    headers: { cookie: `${SESSION_COOKIE}=${cookie}` },
  });
  const id = created.json().id as number;

  const db = getDb();
  const sourceId = Number(
    db
      .prepare(
        `INSERT INTO sources (input, username, tg_peer_id, access_hash, title, status, next_check_at, created_at)
         VALUES ('t.me/alpha', 'alpha', '1', '1', 'alpha', 'ok', 0, 0)`,
      )
      .run().lastInsertRowid,
  );
  db.prepare(
    'INSERT INTO subscription_sources (subscription_id, source_id, created_at) VALUES (?, ?, 0)',
  ).run(id, sourceId);
  db.prepare(
    'INSERT INTO keywords (subscription_id, source_id, term, kind, created_at) VALUES (?, NULL, ?, ?, 0)',
  ).run(id, 'ps5', 'include');

  return {
    id,
    source: db.prepare('SELECT * FROM sources WHERE id = ?').get(sourceId) as SourceRow,
  };
}

const matchCount = (id: number) =>
  (
    getDb().prepare('SELECT count(*) c FROM matches WHERE subscription_id = ?').get(id) as {
      c: number;
    }
  ).c;

describe('cutoff after resuming', () => {
  it('takes everything that matches when there was no pause', async () => {
    const { id, source } = await seed();
    posts.list = [post(1, 'продам ps5', 1000), post(2, 'ещё ps5', 2000)];

    await processSource(source);

    expect(matchCount(id)).toBe(2);
  });

  it('skips what was published during the pause after turning on', async () => {
    const { id, source } = await seed();
    getDb().prepare('UPDATE subscriptions SET resumed_at = 5000 WHERE id = ?').run(id);

    posts.list = [post(1, 'ps5 во время паузы', 4999), post(2, 'ps5 после включения', 5001)];

    await processSource(source);

    expect(matchCount(id)).toBe(1);
    expect(
      (
        getDb()
          .prepare('SELECT tg_message_id m FROM matches WHERE subscription_id = ?')
          .get(id) as { m: number }
      ).m,
    ).toBe(2);
  });

  it('does not hide the history of a newly added source', async () => {
    const { id, source } = await seed();
    getDb().prepare('UPDATE subscriptions SET resumed_at = 5000 WHERE id = ?').run(id);
    getDb()
      .prepare('UPDATE subscription_sources SET backfill_pending = 1 WHERE subscription_id = ?')
      .run(id);

    posts.list = [post(1, 'старое ps5', 100)];

    await processSource(source);

    expect(matchCount(id)).toBe(1);
  });
});
