import { beforeEach, describe, expect, it, vi } from 'vitest';

const DAY = 86_400;
const PAGE = 3;

interface TestPost {
  messageId: number;
  text: string;
  date: number;
  link: string;
  senderTitle: null;
  hasMedia: boolean;
  topicId: null;
}

const tg = vi.hoisted(() => ({
  history: [] as TestPost[],
  failWith: null as Error | null,
  pageCalls: 0,
  pageTimes: [] as number[],
}));

vi.mock('../telegram/fetch.js', () => ({
  INITIAL_SCAN: 50,
  MAX_PER_TICK: 200,
  HISTORY_PAGE: PAGE,
  fetchNewPosts: async () => ({ posts: [], hasMore: false }),
  fetchRecentPosts: async () => [],
  latestMessageId: async () => tg.history[tg.history.length - 1]?.messageId ?? 0,
  // Самое новое сообщение старше границы окна — как у настоящего offsetDate.
  findHistoryStart: async (_source: unknown, since: number) =>
    [...tg.history].reverse().find((post) => post.date < since)?.messageId ?? 0,
  fetchHistoryPage: async (_source: unknown, afterId: number) => {
    tg.pageCalls++;
    tg.pageTimes.push(Date.now());
    if (tg.failWith) throw tg.failWith;
    const raw = tg.history.filter((post) => post.messageId > afterId).slice(0, PAGE);
    return {
      posts: raw,
      lastId: raw.reduce((max, post) => Math.max(max, post.messageId), afterId),
      rawCount: raw.length,
    };
  },
}));

const dispatched = vi.hoisted(() => ({ calls: 0 }));
vi.mock('../notify/dispatch.js', () => ({
  dispatchMatch: () => {
    dispatched.calls++;
  },
}));

const { getDb } = await import('../db/index.js');
const { nowSec } = await import('../db/types.js');
const { backfillStep, runBackfill } = await import('./backfill.js');
const { nextBackfillBindingId } = await import('../db/backfill.js');
const { getBoundSource } = await import('../db/sources.js');
const { queueBackfill } = await import('../db/backfill.js');
const { FloodWaitPause } = await import('../telegram/queue.js');
const { configureBackfillPace, holdAfterFlood, resetBackfillPace } =
  await import('../telegram/backfillPace.js');

const now = nowSec();
/** Сообщение, опубликованное `daysAgo` суток назад (плюс смещение в секундах). */
const post = (
  messageId: number,
  daysAgo: number,
  text = `вакансия ${messageId}`,
  offset = 0,
): TestPost => ({
  messageId,
  text,
  date: now - Math.round(daysAgo * DAY) + offset,
  link: `https://t.me/jobs/${messageId}`,
  senderTitle: null,
  hasMedia: false,
  topicId: null,
});

beforeEach(() => {
  getDb().exec(
    `DELETE FROM matches; DELETE FROM keywords; DELETE FROM subscription_sources;
     DELETE FROM sources; DELETE FROM subscriptions; DELETE FROM users;`,
  );
  getDb()
    .prepare(
      'INSERT INTO users (id, telegram_user_id, telegram_chat_id, created_at) VALUES (1, ?, ?, 0)',
    )
    .run('tg1', 'chat1');
  tg.history = [];
  tg.failWith = null;
  tg.pageCalls = 0;
  tg.pageTimes = [];
  dispatched.calls = 0;
  // Темп по умолчанию — десятки секунд между шагами, тестам он не нужен.
  resetBackfillPace();
  configureBackfillPace({ gapMs: 0, jitterMs: 0 });
});

interface Seed {
  subscriptionId: number;
  sourceId: number;
  bindingId: number;
}

function seed(
  options: {
    lastSeen?: number;
    days?: number;
    username?: string;
    sourceStatus?: string;
    dedupHours?: number;
    subscriptionId?: number;
  } = {},
): Seed {
  const db = getDb();
  const subscriptionId =
    options.subscriptionId ??
    Number(
      db
        .prepare(
          `INSERT INTO subscriptions (user_id, name, backfill_days, dedup_window_hours, created_at)
           VALUES (1, 'Вакансии', ?, ?, 0)`,
        )
        .run(options.days ?? 30, options.dedupHours ?? 72).lastInsertRowid,
    );
  const sourceId = Number(
    db
      .prepare(
        `INSERT INTO sources (input, username, tg_peer_id, access_hash, title, status, last_seen_msg_id, created_at)
         VALUES (?, ?, '1', '1', 'Канал', ?, ?, 0)`,
      )
      .run(
        `t.me/${options.username ?? 'jobs'}`,
        options.username ?? 'jobs',
        options.sourceStatus ?? 'ok',
        options.lastSeen ?? 0,
      ).lastInsertRowid,
  );
  const bindingId = Number(
    db
      .prepare(
        `INSERT INTO subscription_sources (subscription_id, source_id, backfill_state, created_at)
         VALUES (?, ?, 'pending', 0)`,
      )
      .run(subscriptionId, sourceId).lastInsertRowid,
  );
  return { subscriptionId, sourceId, bindingId };
}

const stored = (subscriptionId: number) =>
  getDb()
    .prepare(
      'SELECT tg_message_id AS id, origin, is_read AS isRead, dup_of_match_id AS dup FROM matches WHERE subscription_id = ? ORDER BY id',
    )
    .all(subscriptionId) as { id: number; origin: string; isRead: number; dup: number | null }[];

const binding = (bindingId: number) =>
  getDb().prepare('SELECT * FROM subscription_sources WHERE id = ?').get(bindingId) as {
    backfill_state: string;
    backfill_min_id: number;
    backfill_upper_id: number;
    backfill_loaded: number;
    backfill_reached: number | null;
    backfill_error: string | null;
  };

describe('стартовая выгрузка', () => {
  it('читает окно постранично от старых к новым и завершает выгрузку', async () => {
    const { subscriptionId, bindingId } = seed({ lastSeen: 9 });
    // Три поста старше 30 суток, шесть — внутри окна.
    tg.history = [
      post(1, 60),
      post(2, 50),
      post(3, 40),
      post(4, 20),
      post(5, 15),
      post(6, 10),
      post(7, 5),
      post(8, 2),
      post(9, 1),
    ];

    await runBackfill(5000);

    const rows = stored(subscriptionId);
    expect(rows.map((row) => row.id)).toEqual([4, 5, 6, 7, 8, 9]);
    expect(rows.every((row) => row.origin === 'backfill' && row.isRead === 1)).toBe(true);

    const state = binding(bindingId);
    expect(state.backfill_state).toBe('done');
    expect(state.backfill_loaded).toBe(6);
    expect(state.backfill_reached).toBe(tg.history[8]?.date);
    // Шесть постов по три в странице — две страницы; на курсоре источника чтение останавливается.
    expect(tg.pageCalls).toBe(2);
  });

  it('id записей растут вместе с датой публикации', async () => {
    const { subscriptionId } = seed({ lastSeen: 6 });
    tg.history = [post(1, 5), post(2, 4), post(3, 3), post(4, 2), post(5, 1), post(6, 0.5)];

    await runBackfill(5000);

    const dates = getDb()
      .prepare('SELECT message_date d FROM matches WHERE subscription_id = ? ORDER BY id')
      .all(subscriptionId) as { d: number }[];
    expect(dates.map((row) => row.d)).toEqual([...dates.map((row) => row.d)].sort((a, b) => a - b));
  });

  it('не уведомляет о постах выгрузки', async () => {
    seed({ lastSeen: 3 });
    tg.history = [post(1, 3), post(2, 2), post(3, 1)];

    await runBackfill(5000);

    expect(dispatched.calls).toBe(0);
  });

  it('выше курсора источника не читает: там работает обычный опрос', async () => {
    const { subscriptionId } = seed({ lastSeen: 5 });
    tg.history = [
      post(1, 9),
      post(2, 8),
      post(3, 7),
      post(4, 6),
      post(5, 5),
      post(6, 4),
      post(7, 3),
    ];

    await runBackfill(5000);

    expect(stored(subscriptionId).map((row) => row.id)).toEqual([1, 2, 3, 4, 5]);
  });

  it('источник без курсора берёт границу по самому новому сообщению', async () => {
    const { subscriptionId, bindingId } = seed({ lastSeen: 0 });
    tg.history = [post(1, 5), post(2, 4), post(3, 3), post(4, 2)];

    await runBackfill(5000);

    expect(stored(subscriptionId).map((row) => row.id)).toEqual([1, 2, 3, 4]);
    expect(binding(bindingId).backfill_upper_id).toBe(4);
  });

  it('история короче окна читается с самого начала', async () => {
    const { subscriptionId } = seed({ lastSeen: 2, days: 90 });
    tg.history = [post(1, 3), post(2, 2)];

    await runBackfill(5000);

    expect(stored(subscriptionId).map((row) => row.id)).toEqual([1, 2]);
  });

  it('пустой источник завершается сразу', async () => {
    const { bindingId } = seed({ lastSeen: 0 });

    await runBackfill(5000);

    expect(binding(bindingId).backfill_state).toBe('done');
    expect(binding(bindingId).backfill_loaded).toBe(0);
    expect(tg.pageCalls).toBe(0);
  });

  it('если в окне ничего нет, завершается без чтения страниц', async () => {
    const { bindingId } = seed({ lastSeen: 3, days: 7 });
    // Всё старше недели: граница окна совпадает с курсором источника.
    tg.history = [post(1, 40), post(2, 30), post(3, 20)];

    await runBackfill(5000);

    expect(binding(bindingId).backfill_state).toBe('done');
    expect(tg.pageCalls).toBe(0);
  });

  it('применяет ключевые слова подписки', async () => {
    const { subscriptionId } = seed({ lastSeen: 3 });
    getDb()
      .prepare(
        "INSERT INTO keywords (subscription_id, source_id, term, kind, created_at) VALUES (?, NULL, 'backend', 'include', 0)",
      )
      .run(subscriptionId);
    tg.history = [
      post(1, 3, 'нужен backend'),
      post(2, 2, 'нужен дизайнер'),
      post(3, 1, 'ещё backend'),
    ];

    await runBackfill(5000);

    expect(stored(subscriptionId).map((row) => row.id)).toEqual([1, 3]);
  });

  it('паузу подписки в прошлом не применяет: архив — не новости', async () => {
    const { subscriptionId } = seed({ lastSeen: 2 });
    getDb()
      .prepare('UPDATE subscriptions SET resumed_at = ? WHERE id = ?')
      .run(now, subscriptionId);
    tg.history = [post(1, 3), post(2, 2)];

    await runBackfill(5000);

    expect(stored(subscriptionId)).toHaveLength(2);
  });
});

describe('дубли в выгрузке считаются по дате публикации', () => {
  it('повтор через неделю — не дубль, повтор через час — дубль', async () => {
    const { subscriptionId } = seed({ lastSeen: 4, dedupHours: 72 });
    tg.history = [
      post(1, 20, 'одна и та же вакансия'),
      post(2, 13, 'одна и та же вакансия'),
      post(3, 13, 'одна и та же вакансия', 3600),
      post(4, 1, 'другая вакансия'),
    ];

    await runBackfill(5000);

    const rows = stored(subscriptionId);
    expect(rows.map((row) => [row.id, row.dup === null])).toEqual([
      [1, true],
      [2, true],
      [3, false],
      [4, true],
    ]);
  });
});

describe('устойчивость', () => {
  it('после перезапуска продолжает с последнего прочитанного id', async () => {
    const { subscriptionId, bindingId } = seed({ lastSeen: 8 });
    tg.history = [
      post(1, 8),
      post(2, 7),
      post(3, 6),
      post(4, 5),
      post(5, 4),
      post(6, 3),
      post(7, 2),
      post(8, 1),
    ];

    // Подготовка окна и первая страница, затем «процесс упал».
    await backfillStep(getBoundSource(bindingId) as never);
    await backfillStep(getBoundSource(bindingId) as never);
    expect(binding(bindingId).backfill_state).toBe('running');
    expect(binding(bindingId).backfill_min_id).toBe(3);
    expect(stored(subscriptionId)).toHaveLength(3);

    await runBackfill(5000);

    expect(stored(subscriptionId).map((row) => row.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(binding(bindingId).backfill_loaded).toBe(8);
    expect(binding(bindingId).backfill_state).toBe('done');
  });

  it('перекрытие с обычным опросом не создаёт повторов', async () => {
    const { subscriptionId, sourceId } = seed({ lastSeen: 3 });
    tg.history = [post(1, 3), post(2, 2), post(3, 1)];
    // Пост 3 обычный опрос уже успел записать.
    getDb()
      .prepare(
        `INSERT INTO matches (subscription_id, source_id, tg_message_id, text, text_hash, message_date, link, created_at)
         VALUES (?, ?, 3, 'вакансия 3', 'h3', ?, 'l', ?)`,
      )
      .run(subscriptionId, sourceId, tg.history[2]?.date, now);

    await runBackfill(5000);

    const ids = stored(subscriptionId).map((row) => row.id);
    expect([...ids].sort()).toEqual([1, 2, 3]);
  });

  it('ошибка чтения помечает связь failed, остальные продолжают', async () => {
    const broken = seed({ lastSeen: 3, username: 'broken' });
    const healthy = seed({
      lastSeen: 3,
      username: 'healthy',
      subscriptionId: broken.subscriptionId,
    });
    tg.history = [post(1, 3), post(2, 2), post(3, 1)];
    tg.failWith = Object.assign(new Error('400: CHANNEL_PRIVATE'), {
      errorMessage: 'CHANNEL_PRIVATE',
    });

    await runBackfill(5000);

    expect(binding(broken.bindingId).backfill_state).toBe('failed');
    expect(binding(broken.bindingId).backfill_error).toBe(
      'Группа или канал закрыты для аккаунта парсера.',
    );
    expect(binding(healthy.bindingId).backfill_state).toBe('failed');

    // Ошибка исправлена — повтор ставит их в очередь и выгрузка завершается.
    tg.failWith = null;
    expect(queueBackfill(broken.subscriptionId)).toBe(2);
    await runBackfill(5000);
    expect(binding(broken.bindingId).backfill_state).toBe('done');
    expect(binding(broken.bindingId).backfill_error).toBeNull();
  });

  it('пауза Telegram пробрасывается и не делает связь сбойной', async () => {
    const { bindingId } = seed({ lastSeen: 3 });
    tg.history = [post(1, 3), post(2, 2), post(3, 1)];
    tg.failWith = new FloodWaitPause(120);

    await expect(runBackfill(5000)).rejects.toBeInstanceOf(FloodWaitPause);

    expect(binding(bindingId).backfill_state).toBe('running');
    expect(binding(bindingId).backfill_error).toBeNull();

    tg.failWith = null;
    await runBackfill(5000);
    expect(binding(bindingId).backfill_state).toBe('done');
  });

  it('начатый источник дочитывается раньше, чем начинается следующий', async () => {
    const first = seed({ lastSeen: 6, username: 'first' });
    const second = seed({ lastSeen: 6, username: 'second', subscriptionId: first.subscriptionId });
    tg.history = [post(1, 6), post(2, 5), post(3, 4), post(4, 3), post(5, 2), post(6, 1)];

    // Второй источник уже начат, хотя связь у него новее.
    getDb()
      .prepare(
        "UPDATE subscription_sources SET backfill_state = 'running', backfill_min_id = 3, backfill_upper_id = 6 WHERE id = ?",
      )
      .run(second.bindingId);

    expect(nextBackfillBindingId()).toBe(second.bindingId);
  });

  it('не берёт связи, которые читать нечем или не нужно', async () => {
    const closed = seed({ lastSeen: 3, username: 'closed', sourceStatus: 'needs_join' });
    const unresolved = seed({
      lastSeen: 3,
      username: 'unresolved',
      subscriptionId: closed.subscriptionId,
    });
    getDb().prepare('UPDATE sources SET tg_peer_id = NULL WHERE id = ?').run(unresolved.sourceId);
    const disabled = seed({
      lastSeen: 3,
      username: 'disabled',
      subscriptionId: closed.subscriptionId,
    });
    getDb()
      .prepare('UPDATE subscription_sources SET enabled = 0 WHERE id = ?')
      .run(disabled.bindingId);

    expect(nextBackfillBindingId()).toBeUndefined();

    getDb().prepare('UPDATE subscriptions SET enabled = 0 WHERE id = ?').run(closed.subscriptionId);
    getDb().prepare("UPDATE sources SET status = 'ok'").run();
    getDb().prepare('UPDATE sources SET tg_peer_id = 1').run();
    getDb().prepare('UPDATE subscription_sources SET enabled = 1').run();
    // Подписка на паузе — выгрузка ждёт.
    expect(nextBackfillBindingId()).toBeUndefined();
  });
});

describe('темп выгрузки', () => {
  /** Шесть страниц по три сообщения: хватает на несколько шагов подряд. */
  const longHistory = (): TestPost[] =>
    Array.from({ length: 18 }, (_, index) => post(index + 1, 18 - index));

  it('между шагами выдерживает паузу', async () => {
    seed({ lastSeen: 18 });
    tg.history = longHistory();
    configureBackfillPace({ gapMs: 120, jitterMs: 0 });

    await runBackfill(5000);

    expect(tg.pageCalls).toBe(6);
    for (let i = 1; i < tg.pageTimes.length; i++) {
      expect(tg.pageTimes[i]! - tg.pageTimes[i - 1]!).toBeGreaterThanOrEqual(110);
    }
  });

  it('если пауза не влезает в бюджет тика, не ждёт и не берёт лишнего', async () => {
    const { bindingId } = seed({ lastSeen: 18 });
    tg.history = longHistory();
    configureBackfillPace({ gapMs: 10_000, jitterMs: 0 });

    const startedAt = Date.now();
    await runBackfill(500); // подготовка окна
    await runBackfill(500); // страницу ещё рано: пауза после подготовки

    expect(Date.now() - startedAt).toBeLessThan(400);
    expect(tg.pageCalls).toBe(0);
    expect(binding(bindingId).backfill_state).toBe('running');
  });

  it('после срыва Telegram выгрузка молчит, пока не кончится пауза', async () => {
    const { bindingId } = seed({ lastSeen: 18 });
    tg.history = longHistory();
    holdAfterFlood(600);

    await runBackfill(5000);

    expect(tg.pageCalls).toBe(0);
    expect(binding(bindingId).backfill_state).toBe('pending');

    // Пауза прошла: тот же вызов уже работает.
    resetBackfillPace();
    configureBackfillPace({ gapMs: 0, jitterMs: 0 });
    await runBackfill(5000);
    expect(binding(bindingId).backfill_state).toBe('done');
  });

  it('срыв, пришедший из другого места, тоже останавливает выгрузку на полтора часа', async () => {
    seed({ lastSeen: 18 });
    tg.history = longHistory();
    // Срыв в живом опросе или при добавлении источника: через общую очередь он попадает сюда же.
    const until = holdAfterFlood(5400, nowSec());

    await runBackfill(5000);

    expect(tg.pageCalls).toBe(0);
    expect(until - nowSec()).toBeGreaterThanOrEqual(5400 + 15 * 60 - 2);
  });

  it('упирается в лимит запросов за час и не делает лишних', async () => {
    const { bindingId } = seed({ lastSeen: 18 });
    tg.history = longHistory();
    configureBackfillPace({ hourlyLimit: 3 });

    await runBackfill(5000);

    // Подготовка окна и две страницы; на четвёртом запросе выгрузка встала.
    expect(tg.pageCalls).toBe(2);
    expect(binding(bindingId).backfill_state).toBe('running');

    await runBackfill(5000);
    expect(tg.pageCalls).toBe(2);
  });

  it('источник без курсора стоит два запроса: окно и последнее сообщение', async () => {
    seed({ lastSeen: 0 });
    tg.history = longHistory();
    configureBackfillPace({ hourlyLimit: 2 });

    await runBackfill(5000);

    // Два запроса ушли на подготовку окна, лимит выбран, страниц нет.
    expect(tg.pageCalls).toBe(0);
  });

  it('связь не помечается сбойной, когда выгрузка ждёт паузу', async () => {
    const { bindingId } = seed({ lastSeen: 18 });
    tg.history = longHistory();
    holdAfterFlood(60);

    await runBackfill(5000);

    expect(binding(bindingId).backfill_error).toBeNull();
    expect(binding(bindingId).backfill_state).not.toBe('failed');
  });
});
