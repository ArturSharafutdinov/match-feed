import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { getDb } from './index.js';
import { getMatch, insertMatch } from './matches.js';
import { getSubscription } from './subscriptions.js';
import { nowSec } from './types.js';
import { createSession, SESSION_COOKIE } from '../auth/session.js';
import { textHash } from '../matching/rules.js';
import { dispatchMatch, THROTTLE_PER_HOUR } from '../notify/dispatch.js';
import { runDigestTick } from '../notify/digest.js';
import { subscribe, type AddressedEvent } from '../notify/feed.js';
import { runRetention } from '../maintenance/retention.js';

const OWNER = 1;
const MEMBER = 2;
const STRANGER = 3;

let app: FastifyInstance;
const cookies: Record<number, string> = {};

interface Inject {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  url: string;
  payload?: Record<string, unknown>;
}

const as = (userId: number) => (options: Inject) =>
  app.inject({ ...options, headers: { cookie: `${SESSION_COOKIE}=${cookies[userId]}` } });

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
    `DELETE FROM member_matches; DELETE FROM subscription_members;
     DELETE FROM matches; DELETE FROM keywords; DELETE FROM subscription_source_sets;
     DELETE FROM source_set_items; DELETE FROM source_sets; DELETE FROM subscription_sources;
     DELETE FROM sources; DELETE FROM subscriptions; DELETE FROM sessions;
     DELETE FROM app_state; DELETE FROM users;`,
  );
  const names: Record<number, string> = { 1: 'Владелец', 2: 'Участник', 3: 'Посторонний' };
  for (const id of [OWNER, MEMBER, STRANGER]) {
    db.prepare(
      `INSERT INTO users (id, telegram_user_id, telegram_chat_id, display_name, created_at)
       VALUES (?, ?, ?, ?, 0)`,
    ).run(id, `tg${id}`, `chat${id}`, names[id]);
    cookies[id] = createSession(id);
  }
});

async function createSubscription(userId: number, name = 'Приставки'): Promise<number> {
  return (await as(userId)({ method: 'POST', url: '/api/subscriptions', payload: { name } })).json()
    .id as number;
}

function seedSource(subscriptionId: number, username = 'alpha'): number {
  const db = getDb();
  const sourceId = Number(
    db
      .prepare(
        `INSERT INTO sources (input, username, tg_peer_id, access_hash, title, status, created_at)
         VALUES (?, ?, '1', '1', ?, 'ok', 0)`,
      )
      .run(`t.me/${username}`, username, username).lastInsertRowid,
  );
  db.prepare(
    'INSERT INTO subscription_sources (subscription_id, source_id, created_at) VALUES (?, ?, 0)',
  ).run(subscriptionId, sourceId);
  return sourceId;
}

const share = (subscriptionId: number, userId = MEMBER) =>
  as(OWNER)({
    method: 'POST',
    url: `/api/subscriptions/${subscriptionId}/members`,
    payload: { user_id: userId },
  });

/** Совпадение проходит тот же путь, что и в поллере: вставка и затем рассылка. */
let messageCounter = 0;
function addMatch(subscriptionId: number, sourceId: number, text = 'продам PS5'): number {
  messageCounter++;
  const id = insertMatch({
    subscriptionId,
    sourceId,
    tgMessageId: messageCounter,
    text,
    textHash: textHash(`${text} ${messageCounter}`),
    messageDate: nowSec(),
    link: `https://t.me/alpha/${messageCounter}`,
    matchedTerms: [],
    senderTitle: null,
    hasMedia: false,
    dupOfMatchId: null,
  });
  if (id === null) throw new Error('совпадение не вставилось');
  const subscription = getSubscription(subscriptionId);
  const match = getMatch(id);
  if (!subscription || !match) throw new Error('нет подписки или совпадения');
  dispatchMatch(subscription, match);
  return id;
}

function capture(): { events: AddressedEvent[]; stop: () => void } {
  const events: AddressedEvent[] = [];
  const stop = subscribe((message) => events.push(message));
  return { events, stop: () => void stop() };
}

const feed = async (userId: number, query = '') =>
  (await as(userId)({ method: 'GET', url: `/api/matches${query}` })).json() as {
    items: { id: number; is_read: number }[];
  };

const stats = async (userId: number) =>
  (await as(userId)({ method: 'GET', url: '/api/stats' })).json() as {
    unreadTotal: number;
    unreadBySubscription: Record<number, number>;
  };

const listOf = async (userId: number) =>
  (await as(userId)({ method: 'GET', url: '/api/subscriptions' })).json() as {
    id: number;
    name: string;
    enabled: number;
    delivery_mode: string;
    is_own: number;
    owner_name: string | null;
    paused_by_owner: number;
    member_count: number;
    unread: number;
  }[];

describe('подключение участника', () => {
  it('владелец добавляет человека, и подписка появляется у того в списке как чужая', async () => {
    const id = await createSubscription(OWNER);

    const added = await share(id);
    expect(added.statusCode).toBe(201);

    const mine = await listOf(MEMBER);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ id, name: 'Приставки', is_own: 0, owner_name: 'Владелец' });

    const owners = await listOf(OWNER);
    expect(owners[0]).toMatchObject({ is_own: 1, owner_name: null, member_count: 1 });
  });

  it('повторное добавление безвредно, а себя и несуществующего добавить нельзя', async () => {
    const id = await createSubscription(OWNER);
    expect((await share(id)).statusCode).toBe(201);
    expect((await share(id)).statusCode).toBe(200);

    expect((await share(id, OWNER)).statusCode).toBe(400);
    expect((await share(id, 999)).statusCode).toBe(404);
  });

  it('звать можно только того, кто уже вошёл через бота', async () => {
    const id = await createSubscription(OWNER);
    getDb()
      .prepare('INSERT INTO users (id, display_name, created_at) VALUES (9, ?, 0)')
      .run('Заглушка');

    expect((await share(id, 9)).statusCode).toBe(404);
  });

  it('список для выбора не включает самого пользователя и записи без Telegram', async () => {
    getDb()
      .prepare('INSERT INTO users (id, display_name, created_at) VALUES (9, ?, 0)')
      .run('Заглушка');

    const directory = (await as(OWNER)({ method: 'GET', url: '/api/users' })).json() as {
      id: number;
    }[];
    expect(directory.map((user) => user.id).sort()).toEqual([MEMBER, STRANGER]);
  });

  it('участник начинает с режима доставки владельца', async () => {
    const id = await createSubscription(OWNER);
    await as(OWNER)({
      method: 'PATCH',
      url: `/api/subscriptions/${id}`,
      payload: { delivery_mode: 'digest', digest_interval_min: 30 },
    });
    await share(id);

    const mine = (await listOf(MEMBER))[0];
    expect(mine).toMatchObject({ delivery_mode: 'digest', digest_interval_min: 30 });
  });
});

describe('доступ на чтение', () => {
  it('участник видит источники, слова и наборы подписки', async () => {
    const id = await createSubscription(OWNER);
    seedSource(id);
    await as(OWNER)({
      method: 'POST',
      url: `/api/subscriptions/${id}/keywords`,
      payload: { term: 'ps5', kind: 'include' },
    });
    await share(id);

    const sources = await as(MEMBER)({ method: 'GET', url: `/api/subscriptions/${id}/sources` });
    const keywords = await as(MEMBER)({ method: 'GET', url: `/api/subscriptions/${id}/keywords` });
    const sets = await as(MEMBER)({ method: 'GET', url: `/api/subscriptions/${id}/source-sets` });

    expect(sources.json()).toHaveLength(1);
    expect(keywords.json()).toHaveLength(1);
    expect(sets.statusCode).toBe(200);
  });

  it('посторонний не видит ничего: ни подписки, ни источников, ни слов', async () => {
    const id = await createSubscription(OWNER);
    seedSource(id);
    await share(id);

    expect(await listOf(STRANGER)).toHaveLength(0);
    for (const url of [
      `/api/subscriptions/${id}/sources`,
      `/api/subscriptions/${id}/keywords`,
      `/api/subscriptions/${id}/source-sets`,
      `/api/subscriptions/${id}/members`,
    ]) {
      expect((await as(STRANGER)({ method: 'GET', url })).statusCode).toBe(404);
    }
  });

  it('состав подключённого неопубликованного набора участнику виден', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    const set = (
      await as(OWNER)({ method: 'POST', url: '/api/source-sets', payload: { name: 'Барахолки' } })
    ).json().id as number;
    await as(OWNER)({
      method: 'POST',
      url: `/api/source-sets/${set}/sources`,
      payload: { source_id: sourceId },
    });
    await as(OWNER)({
      method: 'POST',
      url: `/api/subscriptions/${id}/source-sets`,
      payload: { source_set_id: set },
    });
    await share(id);

    const composition = await as(MEMBER)({ method: 'GET', url: `/api/source-sets/${set}/sources` });
    expect(composition.statusCode).toBe(200);
    expect(composition.json()).toHaveLength(1);

    // А постороннему этот набор по-прежнему не показывается.
    expect(
      (await as(STRANGER)({ method: 'GET', url: `/api/source-sets/${set}/sources` })).statusCode,
    ).toBe(404);
  });
});

describe('участник не может править', () => {
  async function shared() {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    const keyword = (
      await as(OWNER)({
        method: 'POST',
        url: `/api/subscriptions/${id}/keywords`,
        payload: { term: 'ps5', kind: 'include' },
      })
    ).json().id as number;
    const binding = getDb()
      .prepare('SELECT id FROM subscription_sources WHERE subscription_id = ?')
      .get(id) as { id: number };
    await share(id);
    return { id, sourceId, keyword, binding: binding.id };
  }

  it('источники: добавить, изменить, убрать, проверить', async () => {
    const { id, binding } = await shared();

    const calls: Inject[] = [
      { method: 'POST', url: `/api/subscriptions/${id}/sources`, payload: { input: 't.me/beta' } },
      { method: 'PATCH', url: `/api/bindings/${binding}`, payload: { enabled: false } },
      { method: 'DELETE', url: `/api/bindings/${binding}` },
      { method: 'POST', url: `/api/bindings/${binding}/test` },
    ];
    for (const call of calls) {
      expect((await as(MEMBER)(call)).statusCode, `${call.method} ${call.url}`).toBe(403);
    }
    expect(
      await as(OWNER)({ method: 'GET', url: `/api/subscriptions/${id}/sources` }).then((r) =>
        r.json(),
      ),
    ).toHaveLength(1);
  });

  it('ключевые слова: добавить и удалить', async () => {
    const { id, keyword } = await shared();

    const add = await as(MEMBER)({
      method: 'POST',
      url: `/api/subscriptions/${id}/keywords`,
      payload: { term: 'xbox', kind: 'include' },
    });
    const bulk = await as(MEMBER)({
      method: 'POST',
      url: `/api/subscriptions/${id}/keywords/bulk`,
      payload: { include: ['xbox', 'playstation'] },
    });
    const remove = await as(MEMBER)({ method: 'DELETE', url: `/api/keywords/${keyword}` });

    expect(add.statusCode).toBe(403);
    expect(bulk.statusCode).toBe(403);
    expect(remove.statusCode).toBe(403);
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM keywords').get()).toEqual({ n: 1 });
  });

  it('общие настройки, удаление, наборы и состав участников', async () => {
    const { id } = await shared();

    const calls: Inject[] = [
      { method: 'PATCH', url: `/api/subscriptions/${id}`, payload: { name: 'Моя' } },
      { method: 'PATCH', url: `/api/subscriptions/${id}`, payload: { poll_interval_sec: 600 } },
      { method: 'PATCH', url: `/api/subscriptions/${id}`, payload: { retention_days: 1 } },
      { method: 'PATCH', url: `/api/subscriptions/${id}`, payload: { dedup_window_hours: 0 } },
      { method: 'DELETE', url: `/api/subscriptions/${id}` },
      {
        method: 'POST',
        url: `/api/subscriptions/${id}/source-sets`,
        payload: { source_set_id: 1 },
      },
      { method: 'GET', url: `/api/subscriptions/${id}/members` },
      { method: 'POST', url: `/api/subscriptions/${id}/members`, payload: { user_id: STRANGER } },
      { method: 'DELETE', url: `/api/subscriptions/${id}/members/${OWNER}` },
    ];
    for (const call of calls) {
      expect((await as(MEMBER)(call)).statusCode, `${call.method} ${call.url}`).toBe(403);
    }

    const stored = getSubscription(id);
    expect(stored).toMatchObject({ name: 'Приставки', poll_interval_sec: 120, retention_days: 90 });
  });

  it('смешанная правка отклоняется целиком: личное не проходит вместе с общим', async () => {
    const { id } = await shared();

    const response = await as(MEMBER)({
      method: 'PATCH',
      url: `/api/subscriptions/${id}`,
      payload: { delivery_mode: 'silent', name: 'Взлом' },
    });

    expect(response.statusCode).toBe(403);
    const mine = (await listOf(MEMBER))[0];
    expect(mine?.delivery_mode).toBe('instant');
  });
});

describe('личные настройки участника', () => {
  it('режим, тихие часы и пауза меняются только у него', async () => {
    const id = await createSubscription(OWNER);
    await share(id);

    const response = await as(MEMBER)({
      method: 'PATCH',
      url: `/api/subscriptions/${id}`,
      payload: { delivery_mode: 'silent', enabled: false, quiet_hours: { from: 23, to: 8 } },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ is_own: 0, delivery_mode: 'silent', enabled: 0 });

    const mine = (await listOf(MEMBER))[0];
    expect(mine).toMatchObject({ delivery_mode: 'silent', enabled: 0, paused_by_owner: 0 });

    const theirs = (await listOf(OWNER))[0];
    expect(theirs).toMatchObject({ delivery_mode: 'instant', enabled: 1 });
  });

  it('пауза владельца отражается у участника отдельным признаком, не мешая его собственной', async () => {
    const id = await createSubscription(OWNER);
    await share(id);
    await as(OWNER)({
      method: 'PATCH',
      url: `/api/subscriptions/${id}`,
      payload: { enabled: false },
    });

    const mine = (await listOf(MEMBER))[0];
    expect(mine).toMatchObject({ paused_by_owner: 1, enabled: 1 });
  });
});

describe('«прочитано» у каждого своё', () => {
  it('накопленное до подключения участнику не кажется новым', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    addMatch(id, sourceId);
    addMatch(id, sourceId);

    await share(id);

    expect((await stats(MEMBER)).unreadTotal).toBe(0);
    const items = (await feed(MEMBER)).items;
    expect(items).toHaveLength(2);
    expect(items.every((item) => item.is_read === 1)).toBe(true);

    // У владельца при этом оба остаются непрочитанными.
    expect((await stats(OWNER)).unreadTotal).toBe(2);
  });

  it('новое после подключения непрочитано у обоих, а чтение одного не трогает другого', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    await share(id);

    const first = addMatch(id, sourceId);
    addMatch(id, sourceId);

    expect((await stats(OWNER)).unreadTotal).toBe(2);
    expect((await stats(MEMBER)).unreadTotal).toBe(2);
    expect((await stats(MEMBER)).unreadBySubscription[id]).toBe(2);

    await as(MEMBER)({ method: 'POST', url: `/api/matches/${first}/read` });

    expect((await stats(MEMBER)).unreadTotal).toBe(1);
    expect((await stats(OWNER)).unreadTotal).toBe(2);

    const ownersItem = (await feed(OWNER)).items.find((item) => item.id === first);
    const membersItem = (await feed(MEMBER)).items.find((item) => item.id === first);
    expect(ownersItem?.is_read).toBe(0);
    expect(membersItem?.is_read).toBe(1);
  });

  it('фильтр «только непрочитанные» работает по личному состоянию', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    await share(id);
    const first = addMatch(id, sourceId);
    addMatch(id, sourceId);

    await as(MEMBER)({ method: 'POST', url: `/api/matches/${first}/read` });

    expect((await feed(MEMBER, '?unread=1')).items).toHaveLength(1);
    expect((await feed(OWNER, '?unread=1')).items).toHaveLength(2);
  });

  it('«прочитать всё» участника не затрагивает владельца и наоборот', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    await share(id);
    addMatch(id, sourceId);
    addMatch(id, sourceId);

    await as(MEMBER)({ method: 'POST', url: '/api/matches/read-all' });
    expect((await stats(MEMBER)).unreadTotal).toBe(0);
    expect((await stats(OWNER)).unreadTotal).toBe(2);

    await as(OWNER)({ method: 'POST', url: `/api/matches/read-all?subscriptionId=${id}` });
    expect((await stats(OWNER)).unreadTotal).toBe(0);
  });

  it('посторонний чужих совпадений не видит и прочитанным их не делает', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    await share(id);
    const match = addMatch(id, sourceId);

    expect((await feed(STRANGER)).items).toHaveLength(0);
    await as(STRANGER)({ method: 'POST', url: `/api/matches/${match}/read` });
    await as(STRANGER)({ method: 'POST', url: '/api/matches/read-all' });

    expect((await stats(OWNER)).unreadTotal).toBe(1);
    expect((await stats(MEMBER)).unreadTotal).toBe(1);
  });
});

describe('уведомления участника', () => {
  const configure = (id: number, patch: Record<string, unknown>) =>
    as(MEMBER)({ method: 'PATCH', url: `/api/subscriptions/${id}`, payload: patch });

  it('мгновенное уходит каждому отдельно и адресовано ему самому', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    await share(id);

    const seen = capture();
    addMatch(id, sourceId);
    seen.stop();

    const notifications = seen.events.filter(
      ({ event }) => event.type === 'new-match' && event.notify,
    );
    expect(notifications.map(({ userId }) => userId).sort()).toEqual([OWNER, MEMBER]);
  });

  it('у участника «тихо»: владельцу уведомление приходит, участнику нет', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    await share(id);
    await configure(id, { delivery_mode: 'silent' });

    const seen = capture();
    addMatch(id, sourceId);
    seen.stop();

    const loud = seen.events.filter(({ event }) => event.type === 'new-match' && event.notify);
    expect(loud.map(({ userId }) => userId)).toEqual([OWNER]);

    // В ленте и в счётчике оно при этом есть.
    expect((await stats(MEMBER)).unreadTotal).toBe(1);
  });

  it('у участника «сводка»: копится и уходит ему одному, владельцу ничего лишнего', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    await share(id);
    await configure(id, { delivery_mode: 'digest', digest_interval_min: 1 });

    const seen = capture();
    addMatch(id, sourceId);
    addMatch(id, sourceId);
    runDigestTick();
    seen.stop();

    const digests = seen.events.filter(({ event }) => event.type === 'digest');
    expect(digests).toHaveLength(1);
    expect(digests[0]?.userId).toBe(MEMBER);
    expect(digests[0]?.event).toMatchObject({ type: 'digest', count: 2 });

    // Повторная сборка пустая: отправленное второй раз не уходит.
    const again = capture();
    runDigestTick();
    again.stop();
    expect(again.events.filter(({ event }) => event.type === 'digest')).toHaveLength(0);
  });

  it('заглушенная для себя подписка не копит ни уведомлений, ни непрочитанного', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    await share(id);
    await configure(id, { enabled: false });

    const seen = capture();
    addMatch(id, sourceId);
    seen.stop();

    expect(
      seen.events.filter(
        ({ userId, event }) => userId === MEMBER && event.type === 'new-match' && event.notify,
      ),
    ).toHaveLength(0);
    expect((await stats(MEMBER)).unreadTotal).toBe(0);
    // У владельца всё как обычно.
    expect((await stats(OWNER)).unreadTotal).toBe(1);

    // После включения приходит только новое, а пропущенное не всплывает.
    await configure(id, { enabled: true });
    expect((await stats(MEMBER)).unreadTotal).toBe(0);
    addMatch(id, sourceId);
    expect((await stats(MEMBER)).unreadTotal).toBe(1);
  });

  it('заглушить подписку со скопившейся сводкой: накопленное в Telegram уже не уйдёт', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    await share(id);
    await configure(id, { delivery_mode: 'digest', digest_interval_min: 1 });
    addMatch(id, sourceId);

    await configure(id, { enabled: false });
    await configure(id, { enabled: true });

    const seen = capture();
    runDigestTick();
    seen.stop();
    expect(
      seen.events.filter(({ userId, event }) => userId === MEMBER && event.type === 'digest'),
    ).toHaveLength(0);
  });

  it('выход из «тихо» не присылает накопленное', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    await share(id);
    // Копим сводку, затем уходим в «тихо» и возвращаемся в «сразу».
    await configure(id, { delivery_mode: 'digest', digest_interval_min: 60 });
    addMatch(id, sourceId);
    await configure(id, { delivery_mode: 'silent' });
    await configure(id, { delivery_mode: 'instant' });

    const seen = capture();
    runDigestTick();
    seen.stop();

    expect(seen.events.filter(({ userId }) => userId === MEMBER)).toHaveLength(0);
  });

  it('тихие часы участника копят уведомление и не мешают владельцу', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    await share(id);
    // Окно из одного текущего часа: конец окна не входит, так что сейчас «тихо».
    const hour = new Date().getHours();
    await configure(id, { quiet_hours: { from: hour, to: (hour + 1) % 24 } });

    const seen = capture();
    addMatch(id, sourceId);
    seen.stop();

    const loud = seen.events.filter(({ event }) => event.type === 'new-match' && event.notify);
    expect(loud.map(({ userId }) => userId)).toEqual([OWNER]);
  });

  it('предохранитель срабатывает на настройках самого участника', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    await share(id);
    // Владельцу поток не мешает: у него «тихо», а участник остаётся в «сразу».
    await as(OWNER)({
      method: 'PATCH',
      url: `/api/subscriptions/${id}`,
      payload: { delivery_mode: 'silent' },
    });

    const seen = capture();
    for (let i = 0; i <= THROTTLE_PER_HOUR; i++) addMatch(id, sourceId);
    seen.stop();

    const mine = (await listOf(MEMBER))[0];
    expect(mine?.delivery_mode).toBe('digest');
    const throttled = seen.events.filter(({ event }) => event.type === 'throttled');
    expect(throttled.map(({ userId }) => userId)).toEqual([MEMBER]);
  });
});

describe('отключение и удаление', () => {
  it('владелец снимает участника: доступ пропадает вместе с его личным состоянием', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    await share(id);
    addMatch(id, sourceId);

    const removed = await as(OWNER)({
      method: 'DELETE',
      url: `/api/subscriptions/${id}/members/${MEMBER}`,
    });
    expect(removed.statusCode).toBe(204);

    expect(await listOf(MEMBER)).toHaveLength(0);
    expect(
      (await as(MEMBER)({ method: 'GET', url: `/api/subscriptions/${id}/sources` })).statusCode,
    ).toBe(404);
    expect((await feed(MEMBER)).items).toHaveLength(0);
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM member_matches').get()).toEqual({ n: 0 });
    // Сама подписка у владельца цела.
    expect((await feed(OWNER)).items).toHaveLength(1);
  });

  it('участник отключается сам, и подписка у владельца остаётся', async () => {
    const id = await createSubscription(OWNER);
    await share(id);

    const left = await as(MEMBER)({ method: 'DELETE', url: `/api/subscriptions/${id}/membership` });
    expect(left.statusCode).toBe(204);

    expect(await listOf(MEMBER)).toHaveLength(0);
    expect((await listOf(OWNER))[0]).toMatchObject({ member_count: 0 });
  });

  it('отключение постороннего ничего не ломает и ничего не раскрывает', async () => {
    const id = await createSubscription(OWNER);
    await share(id);

    const response = await as(STRANGER)({
      method: 'DELETE',
      url: `/api/subscriptions/${id}/membership`,
    });
    expect(response.statusCode).toBe(204);
    expect(await listOf(MEMBER)).toHaveLength(1);
  });

  it('владелец удаляет подписку: участник её теряет', async () => {
    const id = await createSubscription(OWNER);
    await share(id);

    expect(
      (await as(OWNER)({ method: 'DELETE', url: `/api/subscriptions/${id}` })).statusCode,
    ).toBe(204);

    expect(await listOf(MEMBER)).toHaveLength(0);
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM subscription_members').get()).toEqual({
      n: 0,
    });
  });

  it('вернувшийся участник снова начинает с чистого листа', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    await share(id);
    addMatch(id, sourceId);
    await as(OWNER)({ method: 'DELETE', url: `/api/subscriptions/${id}/members/${MEMBER}` });
    addMatch(id, sourceId);

    await share(id);
    expect((await stats(MEMBER)).unreadTotal).toBe(0);
  });
});

describe('чистка архива', () => {
  function ageEverything(): void {
    getDb()
      .prepare('UPDATE matches SET created_at = ?, is_read = 1')
      .run(nowSec() - 200 * 24 * 3600);
  }

  it('совпадение, которое участник не прочитал, не удаляется', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    await share(id);
    const match = addMatch(id, sourceId);
    ageEverything();

    expect(runRetention()).toBe(0);
    expect(getMatch(match)).toBeDefined();

    await as(MEMBER)({ method: 'POST', url: `/api/matches/${match}/read` });
    expect(runRetention()).toBe(1);
    expect(getMatch(match)).toBeUndefined();
  });

  it('заглушенный участник чистке не мешает', async () => {
    const id = await createSubscription(OWNER);
    const sourceId = seedSource(id);
    await share(id);
    await as(MEMBER)({
      method: 'PATCH',
      url: `/api/subscriptions/${id}`,
      payload: { enabled: false },
    });
    addMatch(id, sourceId);
    ageEverything();

    expect(runRetention()).toBe(1);
  });
});
