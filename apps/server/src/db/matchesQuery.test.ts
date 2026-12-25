import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from './index.js';
import { insertMatch } from './matches.js';
import { queryMatches } from './matchesQuery.js';

beforeEach(() => {
  getDb().exec(`
    DELETE FROM matches; DELETE FROM sources; DELETE FROM subscriptions; DELETE FROM users;
    INSERT INTO users (id, created_at) VALUES (1, 0);
    INSERT INTO subscriptions (id, user_id, name, created_at) VALUES (1, 1, 'Jobs', 0);
    INSERT INTO sources (id, input, created_at) VALUES (1, 't.me/a', 0);
  `);
});

const add = (tgMessageId: number, messageDate: number) =>
  insertMatch({
    subscriptionId: 1,
    sourceId: 1,
    tgMessageId,
    text: `post ${tgMessageId}`,
    textHash: String(tgMessageId),
    messageDate,
    link: `https://t.me/a/${tgMessageId}`,
    matchedTerms: [],
    senderTitle: null,
    hasMedia: false,
    dupOfMatchId: null,
  });

describe('order of the feed', () => {
  // A history backfill stores old posts after newer ones.
  it('follows the date of the post, not the order of arrival', () => {
    add(30, 3000);
    add(10, 1000);
    add(20, 2000);

    const page = queryMatches({ userId: 1 });

    expect(page.items.map((item) => item.tg_message_id)).toEqual([30, 20, 10]);
  });

  it('pages in the same order, without gaps or repeats', () => {
    add(30, 3000);
    add(10, 1000);
    add(20, 2000);
    add(21, 2000);

    const seen: number[] = [];
    let cursor: string | undefined;
    do {
      const page = queryMatches({ userId: 1, limit: 1, cursor });
      seen.push(...page.items.map((item) => item.tg_message_id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);

    expect(seen).toEqual([30, 21, 20, 10]);
  });
});

describe('search for names with + and #', () => {
  const texts = [
    'C++ developer',
    'C# developer',
    'Plan C is ready',
    'C++17 and Qt',
    '#remote work',
  ];
  const search = (query: string) =>
    queryMatches({ userId: 1, query })
      .items.map((item) => item.text)
      .sort();

  beforeEach(() => {
    texts.forEach((text, index) => {
      add(index + 1, index);
      getDb()
        .prepare('UPDATE matches SET text = ? WHERE tg_message_id = ?')
        .run(text, index + 1);
    });
  });

  it('tells C, C++ and C# apart, as keywords do', () => {
    expect(search('C++')).toEqual(['C++ developer', 'C++17 and Qt']);
    expect(search('c#')).toEqual(['C# developer']);
    expect(search('C')).toEqual(['Plan C is ready']);
    expect(search('C++ developer')).toEqual(['C++ developer']);
    expect(search('C++17')).toEqual(['C++17 and Qt']);
  });

  it('leaves other words as they were', () => {
    expect(search('remote')).toEqual(['#remote work']);
    expect(search('developer')).toEqual(['C# developer', 'C++ developer']);
  });
});
