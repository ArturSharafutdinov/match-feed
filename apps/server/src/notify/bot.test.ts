import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Bot } from 'grammy';
import type { Update } from 'grammy/types';
import { getDb } from '../db/index.js';
import { addMember } from '../db/members.js';
import { getSubscription } from '../db/repo.js';
import { nowSec } from '../db/types.js';
import { createLoginCode } from '../auth/session.js';
import { BOT_COMMANDS, registerHandlers } from './bot.js';
import { SUBSCRIPTIONS_BUTTON } from './botSubscriptions.js';

const OWNER = 1;
const MEMBER = 2;
const STRANGER = 3;
const UNREGISTERED_TELEGRAM_ID = 777;

interface ApiCall {
  method: string;
  payload: Record<string, unknown>;
}

let bot: Bot;
let calls: ApiCall[];
let editRefused: boolean;
let updateId = 0;

beforeEach(() => {
  const db = getDb();
  db.exec(
    `DELETE FROM member_matches; DELETE FROM subscription_members; DELETE FROM matches;
     DELETE FROM group_sources; DELETE FROM sources; DELETE FROM subscriptions;
     DELETE FROM login_codes; DELETE FROM app_state; DELETE FROM users;`,
  );
  const names: Record<number, string> = { 1: 'Артур', 2: 'Мария', 3: 'Иван' };
  for (const id of [OWNER, MEMBER, STRANGER]) {
    db.prepare(
      `INSERT INTO users (id, telegram_user_id, telegram_chat_id, display_name, created_at)
       VALUES (?, ?, ?, ?, 0)`,
    ).run(id, String(100 + id), String(100 + id), names[id]);
  }

  calls = [];
  editRefused = false;

  // Настоящий Bot со своими обработчиками, но без сети: вызовы к Telegram перехватываются.
  bot = new Bot('123:TEST', {
    botInfo: {
      id: 1,
      is_bot: true,
      first_name: 'Test',
      username: 'test_bot',
      can_join_groups: true,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
    } as never,
  });
  bot.api.config.use(async (_previous, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    if (method === 'editMessageText' && editRefused) {
      return { ok: false, error_code: 400, description: 'Bad Request: message is not modified' } as never;
    }
    return { ok: true, result: true } as never;
  });
  registerHandlers(bot);
});

afterEach(() => vi.restoreAllMocks());

/** Telegram-идентификатор пользователя: у владельца 101, у участника 102, у постороннего 103. */
const telegramId = (userId: number): number => 100 + userId;

function sender(telegramUserId: number) {
  return { id: telegramUserId, is_bot: false, first_name: 'Тест' };
}

function privateChat(telegramUserId: number, type: 'private' | 'group' = 'private') {
  return { id: type === 'private' ? telegramUserId : -5000, type, first_name: 'Тест', title: 'Группа' };
}

async function sendText(text: string, from = telegramId(OWNER), chat: 'private' | 'group' = 'private'): Promise<void> {
  const command = text.startsWith('/') ? text.split(' ')[0] ?? '' : '';
  const update = {
    update_id: ++updateId,
    message: {
      message_id: 1,
      date: nowSec(),
      chat: privateChat(from, chat),
      from: sender(from),
      text,
      ...(command ? { entities: [{ type: 'bot_command', offset: 0, length: command.length }] } : {}),
    },
  } as unknown as Update;
  await bot.handleUpdate(update);
}

async function press(data: string, from = telegramId(OWNER), chat: 'private' | 'group' = 'private'): Promise<void> {
  const update = {
    update_id: ++updateId,
    callback_query: {
      id: String(updateId),
      from: sender(from),
      chat_instance: 'x',
      data,
      message: { message_id: 10, date: nowSec(), chat: privateChat(from, chat), text: 'список' },
    },
  } as unknown as Update;
  await bot.handleUpdate(update);
}

const callsTo = (method: string): ApiCall[] => calls.filter((call) => call.method === method);

function subscriptionOf(userId: number, name: string, enabled = 1): number {
  return Number(
    getDb()
      .prepare('INSERT INTO subscriptions (user_id, name, enabled, created_at) VALUES (?, ?, ?, ?)')
      .run(userId, name, enabled, nowSec()).lastInsertRowid,
  );
}

const inlineData = (call: ApiCall | undefined): string[] => {
  const markup = call?.payload.reply_markup as { inline_keyboard?: { callback_data?: string }[][] } | undefined;
  return (markup?.inline_keyboard ?? []).flat().map((button) => button.callback_data ?? '');
};

describe('команда и кнопка «Подписки»', () => {
  it('команда присылает список со статусом и кнопками', async () => {
    const id = subscriptionOf(OWNER, 'Приставки');
    subscriptionOf(OWNER, 'Ноутбуки', 0);

    await sendText('/subscriptions');

    const sent = callsTo('sendMessage');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.payload.text).toContain('🟢 Приставки — Активна');
    expect(sent[0]?.payload.text).toContain('⚪️ Ноутбуки — Не активна');
    expect(inlineData(sent[0])).toContain(`sub:set:${id}:0`);
  });

  it('постоянная кнопка внизу чата ведёт в тот же список', async () => {
    subscriptionOf(OWNER, 'Приставки');

    await sendText(SUBSCRIPTIONS_BUTTON);

    expect(callsTo('sendMessage')).toHaveLength(1);
    expect(callsTo('sendMessage')[0]?.payload.text).toContain('Приставки');
  });

  it('человеку без аккаунта список не показывается', async () => {
    await sendText('/subscriptions', UNREGISTERED_TELEGRAM_ID);

    const sent = callsTo('sendMessage');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.payload.text).toContain('зарегистрироваться по ссылке-приглашению');
    expect(sent[0]?.payload.text).not.toContain('Приставки');
  });

  it('незнакомый человек не занимает запись владельца, написав команду', async () => {
    getDb().prepare('INSERT INTO users (id, is_admin, created_at) VALUES (50, 1, 0)').run();

    await sendText('/subscriptions', UNREGISTERED_TELEGRAM_ID);

    expect(getDb().prepare('SELECT telegram_user_id FROM users WHERE id = 50').get()).toEqual({
      telegram_user_id: null,
    });
  });

  it('в группе бот молчит: ответ увидят все, а кнопки нажмёт кто угодно', async () => {
    subscriptionOf(OWNER, 'Приставки');

    await sendText('/subscriptions', telegramId(OWNER), 'group');
    await sendText(SUBSCRIPTIONS_BUTTON, telegramId(OWNER), 'group');

    expect(calls).toHaveLength(0);
  });

  it('команда есть в меню бота и стоит первой', () => {
    expect(BOT_COMMANDS[0]?.command).toBe('subscriptions');
    expect(BOT_COMMANDS.map((command) => command.command)).toEqual(
      expect.arrayContaining(['subscriptions', 'login', 'start']),
    );
  });
});

describe('постоянная кнопка приходит вместе с приветствием', () => {
  const keyboardOf = (call: ApiCall | undefined) =>
    call?.payload.reply_markup as { keyboard?: { text: string }[][]; is_persistent?: boolean } | undefined;

  it('на /start от зарегистрированного', async () => {
    await sendText('/start');

    const markup = keyboardOf(callsTo('sendMessage')[0]);
    expect(markup?.keyboard?.flat().map((button) => button.text)).toEqual([SUBSCRIPTIONS_BUTTON]);
    expect(markup?.is_persistent).toBe(true);
  });

  it('после успешного /login', async () => {
    const { code } = createLoginCode();

    await sendText(`/login ${code}`);

    const markup = keyboardOf(callsTo('sendMessage')[0]);
    expect(markup?.keyboard?.flat().map((button) => button.text)).toEqual([SUBSCRIPTIONS_BUTTON]);
  });

  it('но не после неудачного /login', async () => {
    await sendText('/login 000000');

    expect(keyboardOf(callsTo('sendMessage')[0])).toBeUndefined();
  });
});

describe('нажатия на кнопки списка', () => {
  it('«Выключить» выключает подписку, перерисовывает сообщение на месте и подтверждает нажатие', async () => {
    const id = subscriptionOf(OWNER, 'Приставки');

    await press(`sub:set:${id}:0`);

    expect(getSubscription(id)?.enabled).toBe(0);

    const edited = callsTo('editMessageText');
    expect(edited).toHaveLength(1);
    expect(edited[0]?.payload.text).toContain('⚪️ Приставки — Не активна');
    expect(inlineData(edited[0])).toContain(`sub:set:${id}:1`);
    expect(callsTo('sendMessage')).toHaveLength(0);

    const answered = callsTo('answerCallbackQuery');
    expect(answered).toHaveLength(1);
    expect(answered[0]?.payload.text).toBe('Подписка выключена');
  });

  it('«Включить» включает и ставит отсечку, как в приложении', async () => {
    const id = subscriptionOf(OWNER, 'Приставки', 0);

    await press(`sub:set:${id}:1`);

    expect(getSubscription(id)).toMatchObject({ enabled: 1 });
    expect(getSubscription(id)?.resumed_at).toBeGreaterThan(nowSec() - 5);
    expect(callsTo('answerCallbackQuery')[0]?.payload.text).toBe('Подписка включена');
  });

  it('повторное нажатие устаревшей кнопки не переключает подписку обратно', async () => {
    const id = subscriptionOf(OWNER, 'Приставки');

    await press(`sub:set:${id}:0`);
    await press(`sub:set:${id}:0`);

    expect(getSubscription(id)?.enabled).toBe(0);
    expect(callsTo('answerCallbackQuery')[1]?.payload.text).toBe('Подписка уже выключена');
  });

  it('«Обновить» только перерисовывает список', async () => {
    const id = subscriptionOf(OWNER, 'Приставки');
    getDb().prepare('UPDATE subscriptions SET enabled = 0 WHERE id = ?').run(id);

    await press('sub:refresh');

    expect(callsTo('editMessageText')[0]?.payload.text).toContain('Не активна');
    expect(callsTo('answerCallbackQuery')).toHaveLength(1);
  });

  it('чужую подписку нажатием не включить и не выключить', async () => {
    const id = subscriptionOf(OWNER, 'Приставки');

    await press(`sub:set:${id}:0`, telegramId(STRANGER));

    expect(getSubscription(id)?.enabled).toBe(1);
    expect(callsTo('answerCallbackQuery')[0]?.payload.text).toContain('не найдена');
  });

  it('кнопка от удалённой подписки сообщает об этом и показывает актуальный список', async () => {
    subscriptionOf(OWNER, 'Другая');

    await press('sub:set:99999:0');

    expect(callsTo('answerCallbackQuery')[0]?.payload.text).toContain('не найдена');
    expect(callsTo('editMessageText')[0]?.payload.text).toContain('Другая');
  });

  it('мусор в данных кнопки ничего не меняет, но нажатие подтверждается', async () => {
    const id = subscriptionOf(OWNER, 'Приставки');

    await press('sub:set:abc:0');
    await press(`sub:set:${id}:9`);

    expect(getSubscription(id)?.enabled).toBe(1);
    expect(callsTo('editMessageText')).toHaveLength(0);
    expect(callsTo('answerCallbackQuery')).toHaveLength(2);
  });

  it('нажатие незарегистрированного отклоняется предупреждением', async () => {
    const id = subscriptionOf(OWNER, 'Приставки');

    await press(`sub:set:${id}:0`, UNREGISTERED_TELEGRAM_ID);

    expect(getSubscription(id)?.enabled).toBe(1);
    expect(callsTo('answerCallbackQuery')[0]?.payload.text).toContain('зарегистрироваться');
  });

  it('в группе нажатие подтверждается, но ничего не меняет', async () => {
    const id = subscriptionOf(OWNER, 'Приставки');

    await press(`sub:set:${id}:0`, telegramId(OWNER), 'group');

    expect(getSubscription(id)?.enabled).toBe(1);
    expect(callsTo('editMessageText')).toHaveLength(0);
    expect(callsTo('answerCallbackQuery')).toHaveLength(1);
  });

  it('отказ Telegram «сообщение не изменилось» не считается ошибкой', async () => {
    const id = subscriptionOf(OWNER, 'Приставки');
    editRefused = true;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await press(`sub:set:${id}:1`);

    expect(errors).not.toHaveBeenCalled();
    expect(callsTo('answerCallbackQuery')).toHaveLength(1);
  });
});

describe('общие подписки в боте', () => {
  it('участник заглушает общую подписку: меняется только его личное состояние', async () => {
    const id = subscriptionOf(OWNER, 'Приставки');
    const subscription = getSubscription(id);
    if (!subscription) throw new Error('нет подписки');
    addMember(subscription, MEMBER);

    await press(`sub:set:${id}:0`, telegramId(MEMBER));

    expect(getSubscription(id)?.enabled).toBe(1);
    expect(getDb().prepare('SELECT enabled FROM subscription_members').get()).toEqual({ enabled: 0 });
    expect(callsTo('editMessageText')[0]?.payload.text).toContain('Приставки (Артур) — Не активна');
  });

  it('если подписку остановил владелец, участнику кнопки нет, а нажатие устаревшей отказывает', async () => {
    const id = subscriptionOf(OWNER, 'Приставки', 0);
    const subscription = getSubscription(id);
    if (!subscription) throw new Error('нет подписки');
    addMember(subscription, MEMBER);

    await sendText('/subscriptions', telegramId(MEMBER));
    const listed = callsTo('sendMessage')[0];
    expect(listed?.payload.text).toContain('приостановил владелец');
    expect(inlineData(listed)).toEqual(['sub:refresh']);

    await press(`sub:set:${id}:1`, telegramId(MEMBER));
    expect(callsTo('answerCallbackQuery')[0]?.payload.text).toBe('Подписку приостановил владелец');
    expect(getDb().prepare('SELECT enabled FROM subscription_members').get()).toEqual({ enabled: 1 });
  });
});
