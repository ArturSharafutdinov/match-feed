import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../db/index.js';
import { nowSec } from '../db/types.js';
import { createConsumer, ABANDONED_AFTER_DAYS } from '../db/consumers.js';
import { runRetention } from './retention.js';

const DAY = 86_400;

let subscriptionId: number;
let sourceId: number;
let counter = 0;

beforeEach(() => {
  const db = getDb();
  db.exec(
    `DELETE FROM consumers; DELETE FROM member_matches; DELETE FROM matches; DELETE FROM subscription_sources;
     DELETE FROM sources; DELETE FROM subscriptions; DELETE FROM users;`,
  );
  db.prepare(
    'INSERT INTO users (id, telegram_user_id, telegram_chat_id, created_at) VALUES (1, ?, ?, 0)',
  ).run('tg1', 'chat1');
  subscriptionId = Number(
    db
      .prepare(
        "INSERT INTO subscriptions (user_id, name, retention_days, created_at) VALUES (1, 'Вакансии', 90, 0)",
      )
      .run().lastInsertRowid,
  );
  sourceId = Number(
    db
      .prepare(
        "INSERT INTO sources (input, username, status, created_at) VALUES ('t.me/jobs', 'jobs', 'ok', 0)",
      )
      .run().lastInsertRowid,
  );
});

/** Запись возраста `ageDays` суток; `read` — прочитана ли в ленте. */
function add(ageDays: number, options: { read?: boolean; dupOf?: number } = {}): number {
  counter++;
  return Number(
    getDb()
      .prepare(
        `INSERT INTO matches (subscription_id, source_id, tg_message_id, text, text_hash, message_date, link,
                              is_read, dup_of_match_id, created_at)
         VALUES (?, ?, ?, 'текст', ?, 0, 'l', ?, ?, ?)`,
      )
      .run(
        subscriptionId,
        sourceId,
        counter,
        `h${counter}`,
        options.read ? 1 : 0,
        options.dupOf ?? null,
        nowSec() - ageDays * DAY,
      ).lastInsertRowid,
  );
}

const remaining = () =>
  (
    getDb()
      .prepare('SELECT id FROM matches WHERE subscription_id = ? ORDER BY id')
      .all(subscriptionId) as { id: number }[]
  ).map((row) => row.id);

const purged = () =>
  (
    getDb()
      .prepare('SELECT purged_through_id p FROM subscriptions WHERE id = ?')
      .get(subscriptionId) as { p: number }
  ).p;

const cursor = (consumerId: number, value: number) =>
  getDb().prepare('UPDATE consumers SET cursor = ? WHERE id = ?').run(value, consumerId);

describe('чистка без потребителей', () => {
  it('удаляет прочитанное старше срока, непрочитанное и свежее оставляет', () => {
    const oldRead = add(100, { read: true });
    const oldUnread = add(100);
    const freshRead = add(10, { read: true });

    runRetention();

    expect(remaining()).toEqual([oldUnread, freshRead]);
    expect(oldRead).toBeLessThan(oldUnread);
  });

  it('запоминает наибольший удалённый id', () => {
    const first = add(100, { read: true });
    const second = add(100, { read: true });
    add(100);

    runRetention();

    expect(purged()).toBe(second);
    expect(purged()).toBeGreaterThan(first);
  });

  it('ничего не удалила — отметка не меняется', () => {
    add(10, { read: true });
    runRetention();
    expect(purged()).toBe(0);
  });

  it('отметка не откатывается назад', () => {
    getDb()
      .prepare('UPDATE subscriptions SET purged_through_id = 1000 WHERE id = ?')
      .run(subscriptionId);
    add(100, { read: true });

    runRetention();

    expect(purged()).toBe(1000);
  });
});

describe('чистка с потребителями', () => {
  it('держит курсор потребителя: «прочитано» в ленте значения не имеет', () => {
    const a = add(100);
    const b = add(100, { read: true });
    const c = add(100);
    const { consumer } = createConsumer(subscriptionId, 'parser');
    cursor(consumer.id, b);

    runRetention();

    // a и b подтверждены потребителем и удаляются, хотя a не прочитан в ленте;
    // c прочитан бы — но потребитель его ещё не взял.
    expect(remaining()).toEqual([c]);
    expect(purged()).toBe(b);
    expect(a).toBeLessThan(b);
  });

  it('прочитанное в ленте, но не подтверждённое потребителем остаётся', () => {
    const unconfirmed = add(100, { read: true });
    createConsumer(subscriptionId, 'parser');

    runRetention();

    expect(remaining()).toEqual([unconfirmed]);
    expect(purged()).toBe(0);
  });

  it('при нескольких потребителях держит самый медленный', () => {
    const [a, b, c] = [add(100), add(100), add(100)];
    const fast = createConsumer(subscriptionId, 'быстрый').consumer;
    const slow = createConsumer(subscriptionId, 'медленный').consumer;
    cursor(fast.id, c);
    cursor(slow.id, a);

    runRetention();

    expect(remaining()).toEqual([b, c]);
  });

  it('молодые записи не удаляются, даже если подтверждены', () => {
    const young = add(10);
    const { consumer } = createConsumer(subscriptionId, 'parser');
    cursor(consumer.id, young);

    runRetention();

    expect(remaining()).toEqual([young]);
  });

  it('заброшенный потребитель чистку не держит', () => {
    const a = add(100, { read: true });
    const { consumer } = createConsumer(subscriptionId, 'забытый');
    getDb()
      .prepare('UPDATE consumers SET last_seen_at = ? WHERE id = ?')
      .run(nowSec() - (ABANDONED_AFTER_DAYS + 1) * DAY, consumer.id);

    runRetention();

    // Активных потребителей нет — действует обычное правило «прочитано».
    expect(remaining()).toEqual([]);
    expect(purged()).toBe(a);
  });

  it('потребитель, ни разу не заходивший, но созданный недавно, держит чистку', () => {
    const a = add(100, { read: true });
    createConsumer(subscriptionId, 'новый');

    runRetention();

    expect(remaining()).toEqual([a]);
  });

  it('потребитель, ни разу не заходивший и созданный давно, считается заброшенным', () => {
    add(100, { read: true });
    const { consumer } = createConsumer(subscriptionId, 'старый');
    getDb()
      .prepare('UPDATE consumers SET created_at = ? WHERE id = ?')
      .run(nowSec() - (ABANDONED_AFTER_DAYS + 1) * DAY, consumer.id);

    runRetention();

    expect(remaining()).toEqual([]);
  });

  it('отозванный потребитель чистку не держит', () => {
    add(100, { read: true });
    const { consumer } = createConsumer(subscriptionId, 'отозванный');
    getDb().prepare('UPDATE consumers SET revoked_at = ? WHERE id = ?').run(nowSec(), consumer.id);

    runRetention();

    expect(remaining()).toEqual([]);
  });

  it('дубли уходят вместе с оригиналом', () => {
    const original = add(100);
    const dup = add(100, { dupOf: original });
    const { consumer } = createConsumer(subscriptionId, 'parser');
    cursor(consumer.id, original);

    runRetention();

    expect(remaining()).toEqual([]);
    expect(dup).toBeGreaterThan(original);
  });

  it('несколько подписок чистятся независимо', () => {
    const other = Number(
      getDb()
        .prepare(
          "INSERT INTO subscriptions (user_id, name, retention_days, created_at) VALUES (1, 'Другая', 90, 0)",
        )
        .run().lastInsertRowid,
    );
    add(100, { read: true });
    createConsumer(subscriptionId, 'parser');
    counter++;
    getDb()
      .prepare(
        `INSERT INTO matches (subscription_id, source_id, tg_message_id, text, text_hash, message_date, link, is_read, created_at)
         VALUES (?, ?, ?, 'текст', 'x', 0, 'l', 1, ?)`,
      )
      .run(other, sourceId, counter, nowSec() - 100 * DAY);

    runRetention();

    expect(remaining()).toHaveLength(1);
    const left = getDb()
      .prepare('SELECT COUNT(*) c FROM matches WHERE subscription_id = ?')
      .get(other) as { c: number };
    expect(left.c).toBe(0);
  });
});
