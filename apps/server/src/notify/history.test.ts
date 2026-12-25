import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../db/index.js';
import { insertMatch } from '../db/matches.js';
import { pendingMatches } from '../db/delivery.js';

beforeEach(() => {
  getDb().exec(`
    DELETE FROM matches; DELETE FROM sources; DELETE FROM subscriptions; DELETE FROM users;
    INSERT INTO users (id, created_at) VALUES (9, 0);
    INSERT INTO subscriptions (id, user_id, name, created_at) VALUES (1, 9, 'Jobs', 0);
    INSERT INTO sources (id, input, created_at) VALUES (1, 't.me/a', 0);
  `);
});

const add = (tgMessageId: number, origin: 'live' | 'backfill') =>
  insertMatch({
    subscriptionId: 1,
    sourceId: 1,
    tgMessageId,
    text: 'post',
    textHash: String(tgMessageId),
    messageDate: tgMessageId,
    link: 'https://t.me/a/1',
    matchedTerms: [],
    senderTitle: null,
    hasMedia: false,
    dupOfMatchId: null,
    origin,
    isRead: origin === 'backfill',
  });

describe('posts loaded from history', () => {
  it('are never waiting to be sent, unlike new ones', () => {
    add(1, 'backfill');
    const fresh = add(2, 'live');

    expect(pendingMatches(1).map((match) => match.id)).toEqual([fresh]);
  });
});
