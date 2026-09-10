import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { getDb } from '../db/index.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  getDb().exec(
    'DELETE FROM matches; DELETE FROM keywords; DELETE FROM group_sources; DELETE FROM sources; DELETE FROM search_groups; DELETE FROM app_state;',
  );
});

/** Резолвленный источник, привязанный к группе — без обращения к Telegram. */
function seedSource(groupId: number, username: string): number {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM sources WHERE username = ?').get(username) as
    | { id: number }
    | undefined;

  const sourceId =
    existing?.id ??
    Number(
      db
        .prepare(
          `INSERT INTO sources (input, username, tg_peer_id, access_hash, title, status, created_at)
           VALUES (?, ?, '1', '1', ?, 'ok', 0)`,
        )
        .run(`t.me/${username}`, username, username).lastInsertRowid,
    );

  db.prepare(
    `INSERT INTO group_sources (search_group_id, source_id, created_at) VALUES (?, ?, 0)
     ON CONFLICT (search_group_id, source_id) DO NOTHING`,
  ).run(groupId, sourceId);

  return sourceId;
}

async function createGroup(name = 'Gaming console'): Promise<number> {
  const response = await app.inject({ method: 'POST', url: '/api/search-groups', payload: { name } });
  expect(response.statusCode).toBe(201);
  return response.json().id as number;
}

describe('группы поиска', () => {
  it('создаются, читаются и обновляются', async () => {
    const id = await createGroup();

    const list = await app.inject({ method: 'GET', url: '/api/search-groups' });
    expect(list.json()).toHaveLength(1);
    expect(list.json()[0]).toMatchObject({ name: 'Gaming console', unread: 0, delivery_mode: 'instant' });

    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/search-groups/${id}`,
      payload: { delivery_mode: 'digest', digest_interval_min: 30, quiet_hours: { from: 23, to: 8 } },
    });
    expect(updated.json()).toMatchObject({ delivery_mode: 'digest', digest_interval_min: 30 });
    expect(JSON.parse(updated.json().quiet_hours)).toEqual({ from: 23, to: 8 });
  });

  it('отвергают пустое имя', async () => {
    const response = await app.inject({ method: 'POST', url: '/api/search-groups', payload: { name: '  ' } });
    expect(response.statusCode).toBe(400);
  });

  it('интервал опроса нельзя опустить ниже минуты', async () => {
    const id = await createGroup();
    const response = await app.inject({
      method: 'PATCH',
      url: `/api/search-groups/${id}`,
      payload: { poll_interval_sec: 5 },
    });
    expect(response.statusCode).toBe(400);
  });
});

describe('источники', () => {
  it('приватная ссылка отклоняется с понятным текстом и до обращения к Telegram', async () => {
    const id = await createGroup();
    const response = await app.inject({
      method: 'POST',
      url: `/api/search-groups/${id}/sources`,
      payload: { input: 'https://t.me/joinchat/AAAAAE' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error).toContain('приватный');
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM sources').get()).toEqual({ n: 0 });
  });
});

describe('ключевые слова', () => {
  it('заводятся всех трёх типов', async () => {
    const groupId = await createGroup();

    for (const kind of ['include', 'require', 'exclude'] as const) {
      const response = await app.inject({
        method: 'POST',
        url: `/api/search-groups/${groupId}/keywords`,
        payload: { term: `слово-${kind}`, kind },
      });
      expect(response.statusCode).toBe(201);
    }

    const list = await app.inject({ method: 'GET', url: `/api/search-groups/${groupId}/keywords` });
    expect(list.json()).toHaveLength(3);
  });

  it('не допускают дублей', async () => {
    const groupId = await createGroup();
    const payload = { term: 'PS5', kind: 'include' as const };

    await app.inject({ method: 'POST', url: `/api/search-groups/${groupId}/keywords`, payload });
    const second = await app.inject({
      method: 'POST',
      url: `/api/search-groups/${groupId}/keywords`,
      payload,
    });

    expect(second.statusCode).toBe(409);
  });

  it('не принимают слово из одних знаков препинания', async () => {
    const groupId = await createGroup();
    const response = await app.inject({
      method: 'POST',
      url: `/api/search-groups/${groupId}/keywords`,
      payload: { term: '!!!', kind: 'include' },
    });
    expect(response.statusCode).toBe(400);
  });

  it('не принимают чужой источник', async () => {
    const first = await createGroup('Первая');
    const second = await createGroup('Вторая');
    const sourceId = seedSource(second, 'other');

    const response = await app.inject({
      method: 'POST',
      url: `/api/search-groups/${first}/keywords`,
      payload: { term: 'PS5', kind: 'include', source_id: sourceId },
    });
    expect(response.statusCode).toBe(400);
  });
});

describe('лента и статистика', () => {
  it('отдаёт пустую ленту и нулевую статистику на чистой базе', async () => {
    const matches = await app.inject({ method: 'GET', url: '/api/matches' });
    expect(matches.json()).toEqual({ items: [], nextCursor: null });

    const stats = await app.inject({ method: 'GET', url: '/api/stats' });
    expect(stats.json()).toMatchObject({ unreadTotal: 0, floodWaitUntil: null, hasSession: false });
  });

  it('считает непрочитанное по группам и умеет прочитать всё', async () => {
    const groupId = await createGroup();
    const sourceId = seedSource(groupId, 'x');
    getDb()
      .prepare(
        `INSERT INTO matches (search_group_id, source_id, tg_message_id, text, text_hash,
                              message_date, link, created_at)
         VALUES (?, ?, 1, 'продам PS5', 'h1', 0, 'https://t.me/x/1', 0)`,
      )
      .run(groupId, sourceId);

    const groups = await app.inject({ method: 'GET', url: '/api/search-groups' });
    expect(groups.json()[0].unread).toBe(1);

    const readAll = await app.inject({ method: 'POST', url: '/api/matches/read-all' });
    expect(readAll.json()).toEqual({ updated: 1 });

    const stats = await app.inject({ method: 'GET', url: '/api/stats' });
    expect(stats.json().unreadTotal).toBe(0);
  });
});

describe('переиспользование источников', () => {
  it('один источник живёт в нескольких группах поиска', async () => {
    const gaming = await createGroup('Gaming console');
    const news = await createGroup('Технологии');
    const sourceId = seedSource(gaming, 'baraholka');

    const linked = await app.inject({
      method: 'POST',
      url: `/api/search-groups/${news}/sources`,
      payload: { source_id: sourceId },
    });

    expect(linked.statusCode).toBe(201);
    expect(linked.json()).toMatchObject({ source_id: sourceId, search_group_id: news });

    // Запись источника по-прежнему одна — Telegram опрашивается один раз.
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM sources').get()).toEqual({ n: 1 });
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM group_sources').get()).toEqual({ n: 2 });

    for (const groupId of [gaming, news]) {
      const list = await app.inject({ method: 'GET', url: `/api/search-groups/${groupId}/sources` });
      expect(list.json()).toHaveLength(1);
    }
  });

  it('добавление той же ссылки во вторую группу не плодит второй источник', async () => {
    const first = await createGroup('Первая');
    const second = await createGroup('Вторая');
    seedSource(first, 'baraholka');

    const response = await app.inject({
      method: 'POST',
      url: `/api/search-groups/${second}/sources`,
      payload: { input: 'https://t.me/baraholka' },
    });

    expect(response.statusCode).toBe(201);
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM sources').get()).toEqual({ n: 1 });
  });

  it('повторная привязка к той же группе не создаёт дубль', async () => {
    const groupId = await createGroup();
    const sourceId = seedSource(groupId, 'baraholka');

    const response = await app.inject({
      method: 'POST',
      url: `/api/search-groups/${groupId}/sources`,
      payload: { source_id: sourceId },
    });

    expect(response.statusCode).toBe(200);
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM group_sources').get()).toEqual({ n: 1 });
  });

  it('привязка к новой группе помечается на догонку истории', async () => {
    const first = await createGroup('Первая');
    const second = await createGroup('Вторая');
    const sourceId = seedSource(first, 'baraholka');

    const linked = await app.inject({
      method: 'POST',
      url: `/api/search-groups/${second}/sources`,
      payload: { source_id: sourceId },
    });

    // Общий курсор источника уже ушёл вперёд, поэтому новая группа без догонки
    // молчала бы до следующего поста.
    expect(linked.json().backfill_pending).toBe(1);
  });

  it('настройки привязки у групп независимы', async () => {
    const first = await createGroup('Первая');
    const second = await createGroup('Вторая');
    const sourceId = seedSource(first, 'baraholka');
    const linked = await app.inject({
      method: 'POST',
      url: `/api/search-groups/${second}/sources`,
      payload: { source_id: sourceId },
    });

    await app.inject({
      method: 'PATCH',
      url: `/api/bindings/${linked.json().binding_id}`,
      payload: { use_own_keywords_only: true, enabled: false },
    });

    const inFirst = await app.inject({ method: 'GET', url: `/api/search-groups/${first}/sources` });
    expect(inFirst.json()[0]).toMatchObject({ use_own_keywords_only: 0, enabled: 1 });

    const inSecond = await app.inject({ method: 'GET', url: `/api/search-groups/${second}/sources` });
    expect(inSecond.json()[0]).toMatchObject({ use_own_keywords_only: 1, enabled: 0 });
  });

  it('отвязка от одной группы не трогает остальные', async () => {
    const first = await createGroup('Первая');
    const second = await createGroup('Вторая');
    const sourceId = seedSource(first, 'baraholka');
    const linked = await app.inject({
      method: 'POST',
      url: `/api/search-groups/${second}/sources`,
      payload: { source_id: sourceId },
    });

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/bindings/${linked.json().binding_id}`,
    });
    expect(removed.statusCode).toBe(204);

    // Источник остался, потому что им пользуется первая группа.
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM sources').get()).toEqual({ n: 1 });
    const inFirst = await app.inject({ method: 'GET', url: `/api/search-groups/${first}/sources` });
    expect(inFirst.json()).toHaveLength(1);
  });

  it('отвязка от последней группы удаляет и сам источник', async () => {
    const groupId = await createGroup();
    seedSource(groupId, 'baraholka');
    const list = await app.inject({ method: 'GET', url: `/api/search-groups/${groupId}/sources` });

    await app.inject({ method: 'DELETE', url: `/api/bindings/${list.json()[0].binding_id}` });

    expect(getDb().prepare('SELECT COUNT(*) AS n FROM sources').get()).toEqual({ n: 0 });
  });

  it('отвязка уносит совпадения только своей группы', async () => {
    const first = await createGroup('Первая');
    const second = await createGroup('Вторая');
    const sourceId = seedSource(first, 'baraholka');
    const linked = await app.inject({
      method: 'POST',
      url: `/api/search-groups/${second}/sources`,
      payload: { source_id: sourceId },
    });

    const insert = getDb().prepare(
      `INSERT INTO matches (search_group_id, source_id, tg_message_id, text, text_hash,
                            message_date, link, created_at)
       VALUES (?, ?, 1, 'продам PS5', 'h1', 0, 'https://t.me/baraholka/1', 0)`,
    );
    insert.run(first, sourceId);
    insert.run(second, sourceId);

    await app.inject({ method: 'DELETE', url: `/api/bindings/${linked.json().binding_id}` });

    const remaining = getDb().prepare('SELECT search_group_id AS g FROM matches').all();
    expect(remaining).toEqual([{ g: first }]);
  });

  it('общий список источников показывает, где каждый используется', async () => {
    const first = await createGroup('Первая');
    const second = await createGroup('Вторая');
    const sourceId = seedSource(first, 'baraholka');
    await app.inject({
      method: 'POST',
      url: `/api/search-groups/${second}/sources`,
      payload: { source_id: sourceId },
    });

    const all = await app.inject({ method: 'GET', url: '/api/sources' });
    expect(all.json()).toHaveLength(1);
    expect(all.json()[0].group_names).toContain('Первая');
    expect(all.json()[0].group_names).toContain('Вторая');
  });
});
