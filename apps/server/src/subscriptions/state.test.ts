import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../db/index.js';
import { addMember, getMembership } from '../db/members.js';
import { getMatch, insertMatch } from '../db/matches.js';
import { getSubscription } from '../db/subscriptions.js';
import { nowSec } from '../db/types.js';
import { textHash } from '../matching/rules.js';
import { dispatchMatch, pendingForMember } from '../notify/dispatch.js';
import { subscribe, type AddressedEvent } from '../notify/feed.js';
import { listStatuses, resumedAtOnEnable, setActive } from './state.js';

const OWNER = 1;
const MEMBER = 2;
const STRANGER = 3;

beforeEach(() => {
  const db = getDb();
  db.exec(
    `DELETE FROM member_matches; DELETE FROM subscription_members; DELETE FROM matches;
     DELETE FROM subscription_sources; DELETE FROM sources; DELETE FROM subscriptions;
     DELETE FROM app_state; DELETE FROM users;`,
  );
  const names: Record<number, string> = { 1: 'Артур', 2: 'Мария', 3: 'Иван' };
  for (const id of [OWNER, MEMBER, STRANGER]) {
    db.prepare(
      `INSERT INTO users (id, telegram_user_id, telegram_chat_id, display_name, created_at)
       VALUES (?, ?, ?, ?, 0)`,
    ).run(id, `tg${id}`, `chat${id}`, names[id]);
  }
});

function createSubscription(userId: number, name: string, enabled = 1): number {
  return Number(
    getDb()
      .prepare('INSERT INTO subscriptions (user_id, name, enabled, created_at) VALUES (?, ?, ?, ?)')
      .run(userId, name, enabled, nowSec()).lastInsertRowid,
  );
}

function share(subscriptionId: number, userId = MEMBER): void {
  const subscription = getSubscription(subscriptionId);
  if (!subscription) throw new Error('нет подписки');
  addMember(subscription, userId);
}

function capture(): { events: AddressedEvent[]; stop: () => void } {
  const events: AddressedEvent[] = [];
  const stop = subscribe((message) => events.push(message));
  return { events, stop: () => void stop() };
}

describe('resumedAtOnEnable', () => {
  it('отсечка нужна только при включении из выключенного состояния', () => {
    expect(resumedAtOnEnable(0, true)).toBeGreaterThan(0);
    expect(resumedAtOnEnable(1, true)).toBeNull();
    expect(resumedAtOnEnable(1, false)).toBeNull();
    expect(resumedAtOnEnable(0, false)).toBeNull();
  });
});

describe('список статусов', () => {
  it('свои идут первыми, внутри группы активные выше остановленных', () => {
    const paused = createSubscription(OWNER, 'Ноутбуки', 0);
    const active = createSubscription(OWNER, 'Приставки');
    const theirs = createSubscription(STRANGER, 'Велосипеды');
    share(theirs);

    const statuses = listStatuses(OWNER);
    expect(statuses.map((status) => status.id)).toEqual([active, paused]);

    const memberView = listStatuses(MEMBER);
    expect(memberView.map((status) => status.id)).toEqual([theirs]);
  });

  it('у своей подписки статус равен её включённости', () => {
    createSubscription(OWNER, 'Приставки');
    createSubscription(OWNER, 'Ноутбуки', 0);

    const byName = Object.fromEntries(listStatuses(OWNER).map((status) => [status.name, status]));
    expect(byName['Приставки']).toMatchObject({
      active: true,
      own: true,
      ownerName: null,
      pausedByOwner: false,
    });
    expect(byName['Ноутбуки']).toMatchObject({ active: false, own: true });
  });

  it('у чужой подписки видны владелец и причина, по которой она не активна', () => {
    const subscription = createSubscription(OWNER, 'Приставки');
    share(subscription);

    expect(listStatuses(MEMBER)[0]).toMatchObject({
      active: true,
      own: false,
      ownerName: 'Артур',
      pausedByOwner: false,
    });

    // Заглушил сам участник.
    setActive(MEMBER, subscription, false);
    expect(listStatuses(MEMBER)[0]).toMatchObject({ active: false, pausedByOwner: false });

    // Остановил владелец: статус «не активна» вне зависимости от личного выбора.
    setActive(MEMBER, subscription, true);
    getDb().prepare('UPDATE subscriptions SET enabled = 0 WHERE id = ?').run(subscription);
    expect(listStatuses(MEMBER)[0]).toMatchObject({ active: false, pausedByOwner: true });
  });

  it('посторонний чужих подписок не видит', () => {
    const subscription = createSubscription(OWNER, 'Приставки');
    share(subscription);
    expect(listStatuses(STRANGER)).toEqual([]);
  });
});

describe('включение и выключение своей подписки', () => {
  it('выключение меняет статус и не трогает отсечку', () => {
    const id = createSubscription(OWNER, 'Приставки');

    const result = setActive(OWNER, id, false);

    expect(result).toMatchObject({ ok: true, changed: true, status: { active: false } });
    expect(getSubscription(id)).toMatchObject({ enabled: 0, resumed_at: null });
  });

  it('включение после паузы ставит отсечку: накопленное за паузу не подтянется', () => {
    const id = createSubscription(OWNER, 'Приставки', 0);

    const result = setActive(OWNER, id, true);

    expect(result).toMatchObject({ ok: true, changed: true, status: { active: true } });
    const stored = getSubscription(id);
    expect(stored?.enabled).toBe(1);
    expect(stored?.resumed_at).toBeGreaterThan(nowSec() - 5);
  });

  it('повторный запрос того же состояния ничего не меняет и сообщает об этом', () => {
    const id = createSubscription(OWNER, 'Приставки');
    getDb().prepare('UPDATE subscriptions SET resumed_at = 123 WHERE id = ?').run(id);

    const result = setActive(OWNER, id, true);

    expect(result).toMatchObject({ ok: true, changed: false });
    // Отсечка осталась прежней: включённую подписку «включить» нельзя.
    expect(getSubscription(id)?.resumed_at).toBe(123);
  });

  it('устаревшая кнопка не переключает подписку обратно', () => {
    const id = createSubscription(OWNER, 'Приставки');
    setActive(OWNER, id, false);

    // Вторая кнопка «Выключить» из старого сообщения.
    expect(setActive(OWNER, id, false)).toMatchObject({ ok: true, changed: false });
    expect(getSubscription(id)?.enabled).toBe(0);
  });

  it('чужую подписку и несуществующую не найти', () => {
    const id = createSubscription(OWNER, 'Приставки');

    expect(setActive(STRANGER, id, false)).toEqual({ ok: false, reason: 'not_found' });
    expect(setActive(OWNER, 99999, false)).toEqual({ ok: false, reason: 'not_found' });
    expect(getSubscription(id)?.enabled).toBe(1);
  });

  it('открытая вкладка узнаёт об изменении, а холостой запрос шума не создаёт', () => {
    const id = createSubscription(OWNER, 'Приставки');

    const seen = capture();
    setActive(OWNER, id, false);
    setActive(OWNER, id, false);
    seen.stop();

    expect(seen.events).toEqual([
      { userId: OWNER, event: { type: 'subscription-changed', subscriptionId: id } },
    ]);
  });
});

describe('включение и выключение чужой подписки', () => {
  it('меняется только личное состояние участника, владелец и остальные не затронуты', () => {
    const id = createSubscription(OWNER, 'Приставки');
    share(id);
    share(id, STRANGER);

    const result = setActive(MEMBER, id, false);

    expect(result).toMatchObject({
      ok: true,
      changed: true,
      status: { active: false, own: false },
    });
    expect(getSubscription(id)?.enabled).toBe(1);
    expect(getMembership(id, MEMBER)?.enabled).toBe(0);
    expect(getMembership(id, STRANGER)?.enabled).toBe(1);
    expect(listStatuses(OWNER)[0]?.active).toBe(true);
  });

  it('подписку, остановленную владельцем, участник не меняет вообще', () => {
    const id = createSubscription(OWNER, 'Приставки');
    share(id);
    getDb().prepare('UPDATE subscriptions SET enabled = 0 WHERE id = ?').run(id);

    expect(setActive(MEMBER, id, false)).toEqual({ ok: false, reason: 'paused_by_owner' });
    expect(setActive(MEMBER, id, true)).toEqual({ ok: false, reason: 'paused_by_owner' });
    expect(getMembership(id, MEMBER)?.enabled).toBe(1);
  });

  it('заглушённое со скопившейся сводкой в Telegram уже не уйдёт', () => {
    const id = createSubscription(OWNER, 'Приставки');
    const sourceId = Number(
      getDb()
        .prepare(
          `INSERT INTO sources (input, username, tg_peer_id, access_hash, status, created_at)
           VALUES ('t.me/a', 'a', '1', '1', 'ok', 0)`,
        )
        .run().lastInsertRowid,
    );
    share(id);
    getDb()
      .prepare("UPDATE subscription_members SET delivery_mode = 'digest' WHERE subscription_id = ?")
      .run(id);

    const matchId = insertMatch({
      subscriptionId: id,
      sourceId,
      tgMessageId: 1,
      text: 'продам PS5',
      textHash: textHash('продам PS5'),
      messageDate: nowSec(),
      link: 'https://t.me/a/1',
      matchedTerms: [],
      senderTitle: null,
      hasMedia: false,
      dupOfMatchId: null,
    });
    const subscription = getSubscription(id);
    const match = matchId === null ? undefined : getMatch(matchId);
    if (!subscription || !match) throw new Error('не вставилось');
    dispatchMatch(subscription, match);

    const member = getMembership(id, MEMBER);
    expect(member && pendingForMember(member.id)).toHaveLength(1);

    setActive(MEMBER, id, false);
    expect(member && pendingForMember(member.id)).toHaveLength(0);
  });

  it('участник отключил, а потом включил: подписка снова активна у него', () => {
    const id = createSubscription(OWNER, 'Приставки');
    share(id);

    setActive(MEMBER, id, false);
    const result = setActive(MEMBER, id, true);

    expect(result).toMatchObject({ ok: true, changed: true, status: { active: true } });
  });
});
