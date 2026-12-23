import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { getDb } from './index.js';
import { activeBindings } from './sources.js';
import { dueSources } from './polling.js';
import { getSubscription } from './subscriptions.js';
import { createSession, SESSION_COOKIE } from '../auth/session.js';
import { nowSec } from './types.js';

let app: FastifyInstance;
let cookie: string;

const as = (options: {
  method: 'GET' | 'POST' | 'PATCH';
  url: string;
  payload?: Record<string, unknown>;
}) => app.inject({ ...options, headers: { cookie: `${SESSION_COOKIE}=${cookie}` } });

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});
afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  const db = getDb();
  db.exec(
    'DELETE FROM matches; DELETE FROM keywords; DELETE FROM subscription_sources; DELETE FROM sources; DELETE FROM subscriptions; DELETE FROM sessions; DELETE FROM users;',
  );
  db.prepare(
    'INSERT INTO users (id, telegram_user_id, telegram_chat_id, created_at) VALUES (1, ?, ?, 0)',
  ).run('tg1', 'chat1');
  cookie = createSession(1);
});

async function subscription(name: string): Promise<number> {
  return (await as({ method: 'POST', url: '/api/subscriptions', payload: { name } })).json()
    .id as number;
}

/** A resolved source that is already due for a check. */
function seedSource(subscriptionId: number, username: string): number {
  const db = getDb();
  const sourceId = Number(
    db
      .prepare(
        `INSERT INTO sources (input, username, tg_peer_id, access_hash, title, status, next_check_at, created_at)
         VALUES (?, ?, '1', '1', ?, 'ok', 0, 0)`,
      )
      .run(`t.me/${username}`, username, username).lastInsertRowid,
  );
  db.prepare(
    'INSERT INTO subscription_sources (subscription_id, source_id, created_at) VALUES (?, ?, 0)',
  ).run(subscriptionId, sourceId);
  return sourceId;
}

const setEnabled = (id: number, enabled: boolean) =>
  as({ method: 'PATCH', url: `/api/subscriptions/${id}`, payload: { enabled } });

describe('pausing a subscription', () => {
  it('does not poll a turned-off subscription or give it matches', async () => {
    const id = await subscription('Gaming console');
    const sourceId = seedSource(id, 'alpha');

    expect(dueSources().map((s) => s.id)).toContain(sourceId);
    expect(activeBindings(sourceId)).toHaveLength(1);

    await setEnabled(id, false);

    expect(dueSources()).toHaveLength(0);
    expect(activeBindings(sourceId)).toHaveLength(0);
  });

  it('keeps sources, keywords and matches through a pause', async () => {
    const id = await subscription('Gaming console');
    const sourceId = seedSource(id, 'alpha');
    await as({
      method: 'POST',
      url: `/api/subscriptions/${id}/keywords`,
      payload: { term: 'PS5', kind: 'include', source_id: null },
    });
    getDb()
      .prepare(
        `INSERT INTO matches (subscription_id, source_id, tg_message_id, text, text_hash,
                              message_date, link, matched_terms, created_at)
         VALUES (?, ?, 1, 'продам ps5', 'h', 0, 'l', '[]', 0)`,
      )
      .run(id, sourceId);

    await setEnabled(id, false);

    const db = getDb();
    expect(
      db.prepare('SELECT count(*) c FROM subscription_sources WHERE subscription_id = ?').get(id),
    ).toEqual({ c: 1 });
    expect(db.prepare('SELECT count(*) c FROM keywords WHERE subscription_id = ?').get(id)).toEqual(
      { c: 1 },
    );
    expect(db.prepare('SELECT count(*) c FROM matches WHERE subscription_id = ?').get(id)).toEqual({
      c: 1,
    });
  });

  it('sets a cutoff on turning on, so the backlog of the pause is not pulled in', async () => {
    const id = await subscription('Gaming console');
    expect(getSubscription(id)?.resumed_at).toBeNull();

    const before = nowSec();
    await setEnabled(id, false);
    await setEnabled(id, true);

    const resumed = getSubscription(id)?.resumed_at;
    expect(resumed).not.toBeNull();
    expect(resumed).toBeGreaterThanOrEqual(before);
  });

  it('does not move the cutoff when other fields of an active one change', async () => {
    const id = await subscription('Gaming console');
    await setEnabled(id, false);
    await setEnabled(id, true);
    const resumed = getSubscription(id)?.resumed_at;

    await as({
      method: 'PATCH',
      url: `/api/subscriptions/${id}`,
      payload: { enabled: true, name: 'Other' },
    });

    expect(getSubscription(id)?.resumed_at).toBe(resumed);
  });
});
