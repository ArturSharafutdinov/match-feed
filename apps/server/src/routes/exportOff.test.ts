import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

// Set after the common setup and before anything reads the configuration.
vi.hoisted(() => {
  process.env.EXPORT_API = '';
});

const { buildApp } = await import('../app.js');
const { getDb } = await import('../db/index.js');
const { linkSource, getBoundSource } = await import('../db/sources.js');
const { createConsumer } = await import('../db/consumers.js');
const { queueBackfill } = await import('../db/backfill.js');
const { insertMatch } = await import('../db/matches.js');
const { runRetention } = await import('../maintenance/retention.js');

let app: FastifyInstance;
beforeAll(async () => {
  app = await buildApp();
  getDb().exec(`
    DELETE FROM subscriptions; DELETE FROM sources; DELETE FROM users;
    INSERT INTO users (id, created_at) VALUES (9, 0);
    INSERT INTO subscriptions (id, user_id, name, backfill_days, retention_days, created_at)
      VALUES (1, 9, 'Jobs', 30, 1, 0);
    INSERT INTO sources (id, input, created_at) VALUES (1, 't.me/a', 0);
  `);
});

describe('with the export API switched off', () => {
  it('does not answer consumers, whatever their token', async () => {
    const { token } = createConsumer(1, 'parser');
    const response = await app.inject({
      url: '/api/export/v1/status',
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).not.toBe(200);
    expect(response.body).not.toContain('cursor');
  });

  it('loads no history, even where a depth was chosen before', () => {
    const binding = linkSource(1, 1, { catchUp: true });

    expect(queueBackfill(1)).toBe(0);
    expect(getBoundSource(binding)).toMatchObject({
      backfill_state: 'none',
      catch_up_pending: 1,
    });
  });

  it('does not let a forgotten consumer hold back cleanup', () => {
    insertMatch({
      subscriptionId: 1,
      sourceId: 1,
      tgMessageId: 1,
      text: 'old',
      textHash: 'old',
      messageDate: 0,
      link: 'https://t.me/a/1',
      matchedTerms: [],
      senderTitle: null,
      hasMedia: false,
      dupOfMatchId: null,
      isRead: true,
    });
    getDb().exec('UPDATE matches SET created_at = 0');

    expect(runRetention()).toBe(1);
  });
});
