import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../db/index.js';
import { findCrossPostOriginal, getMatch, insertMatch } from '../db/matches.js';
import { nowSec, type SubscriptionRow } from '../db/types.js';
import { textHash } from '../matching/rules.js';
import { dispatchMatch, THROTTLE_PER_HOUR } from './dispatch.js';
import { pendingMatches } from '../db/delivery.js';
import { isQuietNow, parseQuietHours } from './quietHours.js';
import { runDigestTick } from './digest.js';
import { subscribe, type FeedEvent } from './feed.js';

function reset(): void {
  const db = getDb();
  db.exec(
    'DELETE FROM matches; DELETE FROM keywords; DELETE FROM subscription_sources; DELETE FROM sources; DELETE FROM subscriptions; DELETE FROM app_state;',
  );
  db.prepare('INSERT INTO users (id, created_at) VALUES (1, 0) ON CONFLICT (id) DO NOTHING').run();
}

function makeSubscription(overrides: Partial<SubscriptionRow> = {}): SubscriptionRow {
  const db = getDb();
  const info = db
    .prepare(
      `INSERT INTO subscriptions (user_id, name, delivery_mode, digest_interval_min, quiet_hours,
                                  dedup_window_hours, created_at)
       VALUES (1, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      overrides.name ?? 'Test',
      overrides.delivery_mode ?? 'instant',
      overrides.digest_interval_min ?? 60,
      overrides.quiet_hours ?? null,
      overrides.dedup_window_hours ?? 24,
      nowSec(),
    );
  return db
    .prepare('SELECT * FROM subscriptions WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as SubscriptionRow;
}

function makeSource(subscriptionId: number, username: string): number {
  const info = getDb()
    .prepare(
      `INSERT INTO sources (input, username, tg_peer_id, access_hash, status, created_at)
       VALUES (?, ?, '1', '1', 'ok', ?)`,
    )
    .run(`t.me/${username}`, username, nowSec());
  const sourceId = Number(info.lastInsertRowid);
  getDb()
    .prepare(
      'INSERT INTO subscription_sources (subscription_id, source_id, created_at) VALUES (?, ?, ?)',
    )
    .run(subscriptionId, sourceId, nowSec());
  return sourceId;
}

function addMatch(
  subscriptionId: number,
  sourceId: number,
  messageId: number,
  text: string,
): number {
  const hash = textHash(text);
  const original = findCrossPostOriginal(subscriptionId, hash, 24);
  const id = insertMatch({
    subscriptionId: subscriptionId,
    sourceId,
    tgMessageId: messageId,
    text,
    textHash: hash,
    messageDate: nowSec(),
    link: `https://t.me/x/${messageId}`,
    matchedTerms: [],
    senderTitle: null,
    hasMedia: false,
    dupOfMatchId: original?.id ?? null,
  });
  return id ?? -1;
}

function capture(): { events: FeedEvent[]; stop: () => void } {
  const events: FeedEvent[] = [];
  const stop = subscribe(({ event }) => events.push(event));
  return { events, stop: () => void stop() };
}

beforeEach(reset);

describe('quiet hours', () => {
  it('parses a valid window and rejects garbage', () => {
    expect(parseQuietHours('{"from":23,"to":8}')).toEqual({ from: 23, to: 8 });
    expect(parseQuietHours('{"from":5,"to":5}')).toBeNull();
    expect(parseQuietHours('not json')).toBeNull();
    expect(parseQuietHours(null)).toBeNull();
  });

  it('handles a window within one day', () => {
    const window = { from: 9, to: 18 };
    expect(isQuietNow(window, at(12))).toBe(true);
    expect(isQuietNow(window, at(8))).toBe(false);
    expect(isQuietNow(window, at(18))).toBe(false);
  });

  it('handles a window across midnight', () => {
    const window = { from: 23, to: 8 };
    expect(isQuietNow(window, at(23))).toBe(true);
    expect(isQuietNow(window, at(3))).toBe(true);
    expect(isQuietNow(window, at(9))).toBe(false);
  });

  const at = (hour: number) => new Date(2026, 0, 1, hour, 30);
});

describe('cross-post deduplication', () => {
  it('treats the same post in a second channel as a duplicate, not a new match', () => {
    const subscription = makeSubscription();
    const first = makeSource(subscription.id, 'alpha');
    const second = makeSource(subscription.id, 'beta');

    const originalId = addMatch(subscription.id, first, 1, 'ЦБ поднял ключевую ставку до 20%');
    const dupId = addMatch(subscription.id, second, 7, 'ЦБ поднял ключевую ставку до 20%!!!');

    expect(getMatch(originalId)?.dup_of_match_id).toBeNull();
    expect(getMatch(dupId)?.dup_of_match_id).toBe(originalId);
  });

  it('inserts nothing when the same message is read again', () => {
    const subscription = makeSubscription();
    const source = makeSource(subscription.id, 'alpha');

    expect(addMatch(subscription.id, source, 1, 'продам PS5')).toBeGreaterThan(0);
    expect(addMatch(subscription.id, source, 1, 'продам PS5')).toBe(-1);
  });

  it('treats a post outside the dedup window as new', () => {
    const subscription = makeSubscription({ dedup_window_hours: 24 });
    const source = makeSource(subscription.id, 'alpha');
    const id = addMatch(subscription.id, source, 1, 'одна и та же новость');

    getDb()
      .prepare('UPDATE matches SET created_at = ? WHERE id = ?')
      .run(nowSec() - 48 * 3600, id);

    expect(
      findCrossPostOriginal(subscription.id, textHash('одна и та же новость'), 24),
    ).toBeUndefined();
  });

  it('turns deduplication off with a zero window', () => {
    const subscription = makeSubscription({ dedup_window_hours: 0 });
    const source = makeSource(subscription.id, 'alpha');
    addMatch(subscription.id, source, 1, 'повтор');
    expect(findCrossPostOriginal(subscription.id, textHash('повтор'), 0)).toBeUndefined();
  });
});

describe('delivery modes', () => {
  it('notifies at once in instant mode', () => {
    const subscription = makeSubscription({ delivery_mode: 'instant' });
    const source = makeSource(subscription.id, 'alpha');
    const match = getMatch(addMatch(subscription.id, source, 1, 'продам PS5'))!;

    const { events, stop } = capture();
    dispatchMatch(subscription, match);
    stop();

    expect(events).toContainEqual({
      type: 'new-match',
      subscriptionId: subscription.id,
      matchId: match.id,
      notify: true,
    });
    expect(getMatch(match.id)?.notified_at).not.toBeNull();
  });

  it('holds matches until the digest and sends them as one event', () => {
    const subscription = makeSubscription({ delivery_mode: 'digest', digest_interval_min: 0 });
    const source = makeSource(subscription.id, 'alpha');

    for (let i = 1; i <= 3; i++) {
      dispatchMatch(
        subscription,
        getMatch(addMatch(subscription.id, source, i, `новость номер ${i}`))!,
      );
    }

    expect(pendingMatches(subscription.id)).toHaveLength(3);

    const { events, stop } = capture();
    runDigestTick();
    stop();

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'digest', subscriptionId: subscription.id, count: 3 });
    expect(pendingMatches(subscription.id)).toHaveLength(0);
  });

  it('never notifies in silent mode', () => {
    const subscription = makeSubscription({ delivery_mode: 'silent' });
    const source = makeSource(subscription.id, 'alpha');
    const match = getMatch(addMatch(subscription.id, source, 1, 'тихий пост'))!;

    const { events, stop } = capture();
    dispatchMatch(subscription, match);
    stop();

    expect(events.every((event) => event.type !== 'digest')).toBe(true);
    expect(events[0]).toMatchObject({ type: 'new-match', notify: false });
    expect(pendingMatches(subscription.id)).toHaveLength(0);
  });

  it('sends what piled up in quiet hours with the first digest', () => {
    const hour = new Date().getHours();
    const subscription = makeSubscription({
      delivery_mode: 'instant',
      quiet_hours: JSON.stringify({ from: hour, to: (hour + 1) % 24 }),
    });
    const source = makeSource(subscription.id, 'alpha');

    dispatchMatch(subscription, getMatch(addMatch(subscription.id, source, 1, 'ночная новость'))!);
    expect(pendingMatches(subscription.id)).toHaveLength(1);

    // The quiet window is over: the digest picks up the backlog.
    getDb()
      .prepare('UPDATE subscriptions SET quiet_hours = NULL WHERE id = ?')
      .run(subscription.id);
    runDigestTick();
    expect(pendingMatches(subscription.id)).toHaveLength(0);
  });

  it('switches a subscription with overly broad keywords to digest', () => {
    const subscription = makeSubscription({ delivery_mode: 'instant' });
    const source = makeSource(subscription.id, 'alpha');

    for (let i = 1; i <= THROTTLE_PER_HOUR + 1; i++) {
      addMatch(subscription.id, source, i, `совпадение ${i}`);
    }
    const last = getMatch(addMatch(subscription.id, source, 9999, 'последнее совпадение'))!;

    const { events, stop } = capture();
    dispatchMatch(subscription, last);
    stop();

    expect(events).toContainEqual({ type: 'throttled', subscriptionId: subscription.id });
    expect(
      (
        getDb()
          .prepare('SELECT delivery_mode AS m FROM subscriptions WHERE id = ?')
          .get(subscription.id) as {
          m: string;
        }
      ).m,
    ).toBe('digest');
  });
});

describe('archive search', () => {
  it('finds old matches by word, not only unread ones', async () => {
    const { queryMatches } = await import('../db/matchesQuery.js');
    const subscription = makeSubscription();
    const source = makeSource(subscription.id, 'alpha');
    addMatch(subscription.id, source, 1, 'Продам PlayStation 5 с двумя джойстиками');
    addMatch(subscription.id, source, 2, 'Продам велосипед');

    getDb().prepare('UPDATE matches SET is_read = 1').run();

    const found = queryMatches({
      userId: 1,
      subscriptionId: subscription.id,
      query: 'playstation',
    });
    expect(found.items).toHaveLength(1);
    expect(found.items[0]?.tg_message_id).toBe(1);
  });

  it('survives quotes and special characters in a query', async () => {
    const { queryMatches } = await import('../db/matchesQuery.js');
    const subscription = makeSubscription();
    const source = makeSource(subscription.id, 'alpha');
    addMatch(subscription.id, source, 1, 'ставка ЦБ');

    expect(() => queryMatches({ userId: 1, query: '"ставка* (ЦБ)' })).not.toThrow();
    expect(queryMatches({ userId: 1, query: '"ставка* (ЦБ)' }).items).toHaveLength(1);
  });

  it('keeps duplicates out of the feed but counts them on the original', async () => {
    const { queryMatches } = await import('../db/matchesQuery.js');
    const subscription = makeSubscription();
    const first = makeSource(subscription.id, 'alpha');
    const second = makeSource(subscription.id, 'beta');
    addMatch(subscription.id, first, 1, 'одна новость на два канала');
    addMatch(subscription.id, second, 1, 'одна новость на два канала');

    const page = queryMatches({ userId: 1, subscriptionId: subscription.id });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.duplicate_count).toBe(1);
  });
});
