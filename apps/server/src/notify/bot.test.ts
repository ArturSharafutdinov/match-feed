import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Bot } from 'grammy';
import type { Update } from 'grammy/types';
import { getDb } from '../db/index.js';
import { addMember } from '../db/members.js';
import { getSubscription } from '../db/subscriptions.js';
import { nowSec } from '../db/types.js';
import { createLoginCode, redeemLoginCode } from '../auth/session.js';
import { localeOfUser, setUserLocale } from '../auth/users.js';
import { BOT_COMMANDS, publishCommands, registerHandlers } from './bot.js';
import { handleEvent } from './botDelivery.js';
import { MAX_BAD_CODES } from './botLoginHandlers.js';
import { subscribe, type AddressedEvent } from './feed.js';
import { setSendGap } from './outbox.js';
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
     DELETE FROM subscription_sources; DELETE FROM sources; DELETE FROM subscriptions;
     DELETE FROM login_codes; DELETE FROM app_state; DELETE FROM users;`,
  );
  const names: Record<number, string> = { 1: 'Alex', 2: 'Maria', 3: 'Ivan' };
  for (const id of [OWNER, MEMBER, STRANGER]) {
    db.prepare(
      `INSERT INTO users (id, telegram_user_id, telegram_chat_id, display_name, created_at)
       VALUES (?, ?, ?, ?, 0)`,
    ).run(id, String(100 + id), String(100 + id), names[id]);
  }

  calls = [];
  editRefused = false;

  // A real Bot with its handlers but no network: calls to Telegram are intercepted.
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
      return {
        ok: false,
        error_code: 400,
        description: 'Bad Request: message is not modified',
      } as never;
    }
    return { ok: true, result: true } as never;
  });
  registerHandlers(bot);
});

afterEach(() => vi.restoreAllMocks());

/** A user’s Telegram id: 101 for the owner, 102 for the member, 103 for the stranger. */
const telegramId = (userId: number): number => 100 + userId;

function sender(telegramUserId: number) {
  return { id: telegramUserId, is_bot: false, first_name: 'Test' };
}

function privateChat(telegramUserId: number, type: 'private' | 'group' = 'private') {
  return {
    id: type === 'private' ? telegramUserId : -5000,
    type,
    first_name: 'Test',
    title: 'Group',
  };
}

async function sendText(
  text: string,
  from = telegramId(OWNER),
  chat: 'private' | 'group' = 'private',
): Promise<void> {
  const command = text.startsWith('/') ? (text.split(' ')[0] ?? '') : '';
  const update = {
    update_id: ++updateId,
    message: {
      message_id: 1,
      date: nowSec(),
      chat: privateChat(from, chat),
      from: sender(from),
      text,
      ...(command
        ? { entities: [{ type: 'bot_command', offset: 0, length: command.length }] }
        : {}),
    },
  } as unknown as Update;
  await bot.handleUpdate(update);
}

async function press(
  data: string,
  from = telegramId(OWNER),
  chat: 'private' | 'group' = 'private',
): Promise<void> {
  const update = {
    update_id: ++updateId,
    callback_query: {
      id: String(updateId),
      from: sender(from),
      chat_instance: 'x',
      data,
      message: { message_id: 10, date: nowSec(), chat: privateChat(from, chat), text: 'list' },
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
  const markup = call?.payload.reply_markup as
    { inline_keyboard?: { callback_data?: string }[][] } | undefined;
  return (markup?.inline_keyboard ?? []).flat().map((button) => button.callback_data ?? '');
};

describe('“Subscriptions” command and button', () => {
  it('lists subscriptions with their status and buttons', async () => {
    const id = subscriptionOf(OWNER, 'Consoles');
    subscriptionOf(OWNER, 'Laptops', 0);

    await sendText('/subscriptions');

    const sent = callsTo('sendMessage');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.payload.text).toContain('🟢 Consoles — Active');
    expect(sent[0]?.payload.text).toContain('⚪️ Laptops — Inactive');
    expect(inlineData(sent[0])).toContain(`sub:set:${id}:0`);
  });

  it('opens the same list from the button below the chat, whatever its language', async () => {
    subscriptionOf(OWNER, 'Consoles');

    await sendText(SUBSCRIPTIONS_BUTTON.en);
    await sendText(SUBSCRIPTIONS_BUTTON.ru);

    expect(callsTo('sendMessage')).toHaveLength(2);
    for (const call of callsTo('sendMessage')) {
      expect(call.payload.text).toContain('Your subscriptions');
      expect(call.payload.text).toContain('Consoles');
    }
  });

  it('shows no list to someone without an account', async () => {
    await sendText('/subscriptions', UNREGISTERED_TELEGRAM_ID);

    const sent = callsTo('sendMessage');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.payload.text).toContain('Register with an invite link');
    expect(sent[0]?.payload.text).not.toContain('Consoles');
  });

  it('does not let a stranger claim the owner record with the command', async () => {
    getDb().prepare('INSERT INTO users (id, is_admin, created_at) VALUES (50, 1, 0)').run();

    await sendText('/subscriptions', UNREGISTERED_TELEGRAM_ID);

    expect(getDb().prepare('SELECT telegram_user_id FROM users WHERE id = 50').get()).toEqual({
      telegram_user_id: null,
    });
  });

  it('stays silent in a group, where anyone could press the buttons', async () => {
    subscriptionOf(OWNER, 'Consoles');

    await sendText('/subscriptions', telegramId(OWNER), 'group');
    await sendText(SUBSCRIPTIONS_BUTTON.en, telegramId(OWNER), 'group');

    expect(calls).toHaveLength(0);
  });

  it('comes first in the command menu', () => {
    expect(BOT_COMMANDS.en[0]?.command).toBe('subscriptions');
    expect(BOT_COMMANDS.en.map((command) => command.command)).toEqual(
      expect.arrayContaining(['subscriptions', 'login', 'start']),
    );
  });

  it('publishes the menu in English by default and in Russian for Russian clients', async () => {
    await publishCommands(bot.api);

    expect(callsTo('setMyCommands').map((call) => call.payload)).toEqual([
      { commands: BOT_COMMANDS.en },
      { commands: BOT_COMMANDS.ru, language_code: 'ru' },
    ]);
  });
});

describe('the keyboard button comes with the greeting', () => {
  const keyboardOf = (call: ApiCall | undefined) =>
    call?.payload.reply_markup as
      { keyboard?: { text: string }[][]; is_persistent?: boolean } | undefined;

  it('on /start from a registered user', async () => {
    await sendText('/start');

    const markup = keyboardOf(callsTo('sendMessage')[0]);
    expect(markup?.keyboard?.flat().map((button) => button.text)).toEqual([
      SUBSCRIPTIONS_BUTTON.en,
    ]);
    expect(markup?.is_persistent).toBe(true);
  });

  it('after a confirmed login', async () => {
    const { code } = createLoginCode();

    await sendText(`/login ${code}`);
    await press(`login:yes:${code}`);

    const markup = keyboardOf(callsTo('sendMessage')[1]);
    expect(markup?.keyboard?.flat().map((button) => button.text)).toEqual([
      SUBSCRIPTIONS_BUTTON.en,
    ]);
  });

  it('but not after a failed /login', async () => {
    await sendText('/login 000000');

    expect(keyboardOf(callsTo('sendMessage')[0])).toBeUndefined();
  });
});

describe('buttons of the subscription list', () => {
  it('“Turn off” turns it off, redraws the message in place and answers the press', async () => {
    const id = subscriptionOf(OWNER, 'Consoles');

    await press(`sub:set:${id}:0`);

    expect(getSubscription(id)?.enabled).toBe(0);

    const edited = callsTo('editMessageText');
    expect(edited).toHaveLength(1);
    expect(edited[0]?.payload.text).toContain('⚪️ Consoles — Inactive');
    expect(inlineData(edited[0])).toContain(`sub:set:${id}:1`);
    expect(callsTo('sendMessage')).toHaveLength(0);

    const answered = callsTo('answerCallbackQuery');
    expect(answered).toHaveLength(1);
    expect(answered[0]?.payload.text).toBe('Subscription turned off');
  });

  it('“Turn on” turns it on and sets the cut-off, as the app does', async () => {
    const id = subscriptionOf(OWNER, 'Consoles', 0);

    await press(`sub:set:${id}:1`);

    expect(getSubscription(id)).toMatchObject({ enabled: 1 });
    expect(getSubscription(id)?.resumed_at).toBeGreaterThan(nowSec() - 5);
    expect(callsTo('answerCallbackQuery')[0]?.payload.text).toBe('Subscription turned on');
  });

  it('does not toggle back when a stale button is pressed again', async () => {
    const id = subscriptionOf(OWNER, 'Consoles');

    await press(`sub:set:${id}:0`);
    await press(`sub:set:${id}:0`);

    expect(getSubscription(id)?.enabled).toBe(0);
    expect(callsTo('answerCallbackQuery')[1]?.payload.text).toBe('The subscription is already off');
  });

  it('“Refresh” only redraws the list', async () => {
    const id = subscriptionOf(OWNER, 'Consoles');
    getDb().prepare('UPDATE subscriptions SET enabled = 0 WHERE id = ?').run(id);

    await press('sub:refresh');

    expect(callsTo('editMessageText')[0]?.payload.text).toContain('Inactive');
    expect(callsTo('answerCallbackQuery')).toHaveLength(1);
  });

  it('cannot turn another user’s subscription on or off', async () => {
    const id = subscriptionOf(OWNER, 'Consoles');

    await press(`sub:set:${id}:0`, telegramId(STRANGER));

    expect(getSubscription(id)?.enabled).toBe(1);
    expect(callsTo('answerCallbackQuery')[0]?.payload.text).toContain('not found');
  });

  it('reports a button of a deleted subscription and shows the current list', async () => {
    subscriptionOf(OWNER, 'Other');

    await press('sub:set:99999:0');

    expect(callsTo('answerCallbackQuery')[0]?.payload.text).toContain('not found');
    expect(callsTo('editMessageText')[0]?.payload.text).toContain('Other');
  });

  it('changes nothing on garbage button data, but answers the press', async () => {
    const id = subscriptionOf(OWNER, 'Consoles');

    await press('sub:set:abc:0');
    await press(`sub:set:${id}:9`);

    expect(getSubscription(id)?.enabled).toBe(1);
    expect(callsTo('editMessageText')).toHaveLength(0);
    expect(callsTo('answerCallbackQuery')).toHaveLength(2);
  });

  it('refuses a press by an unregistered user with a warning', async () => {
    const id = subscriptionOf(OWNER, 'Consoles');

    await press(`sub:set:${id}:0`, UNREGISTERED_TELEGRAM_ID);

    expect(getSubscription(id)?.enabled).toBe(1);
    expect(callsTo('answerCallbackQuery')[0]?.payload.text).toContain('Register');
  });

  it('answers a press in a group but changes nothing', async () => {
    const id = subscriptionOf(OWNER, 'Consoles');

    await press(`sub:set:${id}:0`, telegramId(OWNER), 'group');

    expect(getSubscription(id)?.enabled).toBe(1);
    expect(callsTo('editMessageText')).toHaveLength(0);
    expect(callsTo('answerCallbackQuery')).toHaveLength(1);
  });

  it('does not treat Telegram’s “message is not modified” as an error', async () => {
    const id = subscriptionOf(OWNER, 'Consoles');
    editRefused = true;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await press(`sub:set:${id}:1`);

    expect(errors).not.toHaveBeenCalled();
    expect(callsTo('answerCallbackQuery')).toHaveLength(1);
  });
});

describe('shared subscriptions in the bot', () => {
  it('a member mutes a shared subscription: only their own state changes', async () => {
    const id = subscriptionOf(OWNER, 'Consoles');
    const subscription = getSubscription(id);
    if (!subscription) throw new Error('no subscription');
    addMember(subscription, MEMBER);

    await press(`sub:set:${id}:0`, telegramId(MEMBER));

    expect(getSubscription(id)?.enabled).toBe(1);
    expect(getDb().prepare('SELECT enabled FROM subscription_members').get()).toEqual({
      enabled: 0,
    });
    expect(callsTo('editMessageText')[0]?.payload.text).toContain('Consoles (Alex) — Inactive');
  });

  it('gives a member no button for a paused subscription and refuses a stale one', async () => {
    const id = subscriptionOf(OWNER, 'Consoles', 0);
    const subscription = getSubscription(id);
    if (!subscription) throw new Error('no subscription');
    addMember(subscription, MEMBER);

    await sendText('/subscriptions', telegramId(MEMBER));
    const listed = callsTo('sendMessage')[0];
    expect(listed?.payload.text).toContain('paused by the owner');
    expect(inlineData(listed)).toEqual(['sub:refresh']);

    await press(`sub:set:${id}:1`, telegramId(MEMBER));
    expect(callsTo('answerCallbackQuery')[0]?.payload.text).toBe(
      'The owner has paused this subscription',
    );
    expect(getDb().prepare('SELECT enabled FROM subscription_members').get()).toEqual({
      enabled: 1,
    });
  });
});

describe('“Mark as read” button under a match', () => {
  beforeEach(() => setSendGap(0));

  function matchIn(
    subscriptionId: number,
    messageId = 1,
    text = 'Looking for a developer',
  ): number {
    const db = getDb();
    const sourceId = Number(
      db
        .prepare(
          "INSERT INTO sources (input, username, title, created_at) VALUES (?, 'jobs', 'Channel', 0)",
        )
        .run(`t.me/jobs${subscriptionId}_${messageId}`).lastInsertRowid,
    );
    return Number(
      db
        .prepare(
          `INSERT INTO matches (subscription_id, source_id, tg_message_id, text, text_hash, link,
             message_date, matched_terms, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, '["developer"]', ?)`,
        )
        .run(
          subscriptionId,
          sourceId,
          messageId,
          text,
          `h${messageId}`,
          `https://t.me/jobs/${messageId}`,
          nowSec(),
          nowSec(),
        ).lastInsertRowid,
    );
  }

  const isRead = (matchId: number): number =>
    (
      getDb().prepare('SELECT is_read FROM matches WHERE id = ?').get(matchId) as {
        is_read: number;
      }
    ).is_read;

  function shareWithMember(subscriptionId: number, matchId: number): void {
    addMember(getSubscription(subscriptionId)!, MEMBER);
    getDb()
      .prepare(
        `INSERT INTO member_matches (member_id, match_id, is_read)
         SELECT id, ?, 0 FROM subscription_members WHERE user_id = ?`,
      )
      .run(matchId, MEMBER);
  }

  const memberRead = (matchId: number): number =>
    (
      getDb().prepare('SELECT is_read FROM member_matches WHERE match_id = ?').get(matchId) as {
        is_read: number;
      }
    ).is_read;

  it('sends a notification with the button', async () => {
    const id = matchIn(subscriptionOf(OWNER, 'Jobs'));

    await handleEvent(bot.api, {
      userId: OWNER,
      event: { type: 'new-match', subscriptionId: 1, matchId: id, notify: true },
    });

    const sent = callsTo('sendMessage');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.payload.text).toContain('Looking for a developer');
    expect(inlineData(sent[0])).toEqual([`match:read:${id}`]);
  });

  it('sends a digest as one message per match, in order, each with its button', async () => {
    const subscription = subscriptionOf(OWNER, 'Jobs');
    const ids = [
      matchIn(subscription, 1, 'first'),
      matchIn(subscription, 2, 'second'),
      matchIn(subscription, 3, 'third'),
    ];

    await handleEvent(bot.api, {
      userId: OWNER,
      event: { type: 'digest', subscriptionId: subscription, count: 3, matchIds: ids },
    });

    expect(callsTo('sendMessage').map((call) => inlineData(call)[0])).toEqual(
      ids.map((id) => `match:read:${id}`),
    );
  });

  it('retries after a 429 instead of losing the message', async () => {
    const id = matchIn(subscriptionOf(OWNER, 'Jobs'));
    let refused = false;
    bot.api.config.use(async (previous, method, payload, signal) => {
      if (method === 'sendMessage' && !refused) {
        refused = true;
        return {
          ok: false,
          error_code: 429,
          description: 'Too Many Requests',
          parameters: { retry_after: 0 },
        } as never;
      }
      return previous(method, payload, signal);
    });

    await handleEvent(bot.api, {
      userId: OWNER,
      event: { type: 'new-match', subscriptionId: 1, matchId: id, notify: true },
    });

    expect(callsTo('sendMessage')).toHaveLength(1);
  });

  it('marks the match as read and collapses the message', async () => {
    const id = matchIn(subscriptionOf(OWNER, 'Jobs'));
    const events: AddressedEvent[] = [];
    const stop = subscribe((message) => events.push(message));

    await press(`match:read:${id}`);
    stop();

    expect(isRead(id)).toBe(1);
    const edited = callsTo('editMessageText')[0];
    expect(edited?.payload.text).toBe('✓ Read · Jobs\nhttps://t.me/jobs/1');
    expect(inlineData(edited)).toEqual([`match:unread:${id}`]);
    expect(events.map((message) => [message.userId, message.event.type])).toEqual([
      [OWNER, 'read-changed'],
    ]);
    expect(callsTo('answerCallbackQuery')).toHaveLength(1);
  });

  it('“Mark as unread” makes the match new again and expands the message', async () => {
    const id = matchIn(subscriptionOf(OWNER, 'Jobs'));

    await press(`match:read:${id}`);
    await press(`match:unread:${id}`);

    expect(isRead(id)).toBe(0);
    const edited = callsTo('editMessageText')[1];
    expect(edited?.payload.text).toContain('Looking for a developer');
    expect(inlineData(edited)).toEqual([`match:read:${id}`]);
  });

  it('a member marks only their own copy', async () => {
    const subscription = subscriptionOf(OWNER, 'Jobs');
    const id = matchIn(subscription);
    shareWithMember(subscription, id);

    await press(`match:read:${id}`, telegramId(MEMBER));

    expect(memberRead(id)).toBe(1);
    expect(isRead(id)).toBe(0);
  });

  it('the owner’s mark does not affect a member', async () => {
    const subscription = subscriptionOf(OWNER, 'Jobs');
    const id = matchIn(subscription);
    shareWithMember(subscription, id);

    await press(`match:read:${id}`);

    expect(isRead(id)).toBe(1);
    expect(memberRead(id)).toBe(0);
  });

  it('neither marks nor shows another user’s match by id', async () => {
    const id = matchIn(subscriptionOf(OWNER, 'Jobs'));

    await press(`match:unread:${id}`, telegramId(STRANGER));
    await press(`match:read:${id}`, telegramId(STRANGER));

    expect(isRead(id)).toBe(0);
    expect(callsTo('editMessageText')).toHaveLength(0);
  });

  it('only shows a toast for a match removed from the archive', async () => {
    await press('match:read:999');

    expect(callsTo('editMessageText')).toHaveLength(0);
    expect(callsTo('answerCallbackQuery')[0]?.payload.text).toContain('no longer available');
  });

  it('ignores the button in a group', async () => {
    const id = matchIn(subscriptionOf(OWNER, 'Jobs'));

    await press(`match:read:${id}`, telegramId(OWNER), 'group');

    expect(isRead(id)).toBe(0);
  });
});

describe('login confirmation', () => {
  const lastText = (method: string): unknown => callsTo(method).at(-1)?.payload.text;

  it('/login alone grants nothing and asks to confirm with a warning', async () => {
    const { code, secret } = createLoginCode();

    await sendText(`/login ${code}`);

    expect(redeemLoginCode(code, secret)).toBeNull();
    const sent = callsTo('sendMessage');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.payload.text).toContain(code);
    expect(sent[0]?.payload.text).toContain('only if you opened the sign-in page yourself');
    expect(inlineData(sent[0])).toEqual([`login:yes:${code}`, `login:no:${code}`]);
  });

  it('the confirm button grants the session and removes the buttons', async () => {
    const { code, secret } = createLoginCode();
    await sendText(`/login ${code}`);

    await press(`login:yes:${code}`);

    expect(redeemLoginCode(code, secret)?.user.id).toBe(OWNER);
    expect(callsTo('editMessageText')).toHaveLength(1);
    expect(inlineData(callsTo('editMessageText')[0])).toEqual([]);
    expect(callsTo('answerCallbackQuery')).toHaveLength(1);
  });

  it('the reject button invalidates the code for good', async () => {
    const { code, secret } = createLoginCode();
    await sendText(`/login ${code}`);

    await press(`login:no:${code}`);
    await press(`login:yes:${code}`);
    await sendText(`/login ${code}`);

    expect(redeemLoginCode(code, secret)).toBeNull();
    expect(lastText('sendMessage')).toContain('did not work');
  });

  it('only the user who sent the command can confirm or reject', async () => {
    const { code, secret } = createLoginCode();
    await sendText(`/login ${code}`);

    await press(`login:yes:${code}`, telegramId(MEMBER));
    await press(`login:no:${code}`, telegramId(MEMBER));
    expect(redeemLoginCode(code, secret)).toBeNull();

    await press(`login:yes:${code}`);
    expect(redeemLoginCode(code, secret)?.user.id).toBe(OWNER);
  });

  it('a button cannot claim a code nobody sent /login for', async () => {
    const { code, secret } = createLoginCode();

    await press(`login:yes:${code}`);

    expect(redeemLoginCode(code, secret)).toBeNull();
  });

  it('a second sender of the same code does not take it over', async () => {
    const { code, secret } = createLoginCode();
    await sendText(`/login ${code}`);

    await sendText(`/login ${code}`, telegramId(MEMBER));
    await press(`login:yes:${code}`, telegramId(MEMBER));
    await press(`login:yes:${code}`);

    expect(redeemLoginCode(code, secret)?.user.id).toBe(OWNER);
  });

  it('works in a private chat only', async () => {
    const { code, secret } = createLoginCode();

    await sendText(`/login ${code}`, telegramId(OWNER), 'group');
    expect(callsTo('sendMessage')).toHaveLength(0);

    await sendText(`/login ${code}`);
    await press(`login:yes:${code}`, telegramId(OWNER), 'group');
    expect(redeemLoginCode(code, secret)).toBeNull();
  });

  it('an unregistered user can neither ask nor confirm', async () => {
    const { code, secret } = createLoginCode();

    await sendText(`/login ${code}`, UNREGISTERED_TELEGRAM_ID);
    await press(`login:yes:${code}`, UNREGISTERED_TELEGRAM_ID);

    expect(redeemLoginCode(code, secret)).toBeNull();
    expect(lastText('sendMessage')).toContain('invite link');
  });

  it('an expired code cannot be confirmed', async () => {
    const { code, secret } = createLoginCode();
    await sendText(`/login ${code}`);
    getDb()
      .prepare('UPDATE login_codes SET expires_at = ? WHERE code = ?')
      .run(nowSec() - 1, code);

    await press(`login:yes:${code}`);

    expect(redeemLoginCode(code, secret)).toBeNull();
    expect(lastText('editMessageText')).toContain('expired');
  });

  it('a used code cannot be confirmed again', async () => {
    const { code, secret } = createLoginCode();
    await sendText(`/login ${code}`);
    await press(`login:yes:${code}`);
    redeemLoginCode(code, secret);

    await press(`login:yes:${code}`);
    await sendText(`/login ${code}`);

    expect(lastText('editMessageText')).toContain('already been used');
    expect(lastText('sendMessage')).toContain('did not work');
  });

  it('stops listening after too many wrong codes, even to a right one', async () => {
    const { code, secret } = createLoginCode();
    const wrong = code === '000000' ? '000001' : '000000';
    for (let i = 0; i < MAX_BAD_CODES; i++) await sendText(`/login ${wrong}`);

    await sendText(`/login ${code}`);
    await press(`login:yes:${code}`);

    expect(redeemLoginCode(code, secret)).toBeNull();
    expect(callsTo('sendMessage').at(-1)?.payload.text).toContain('Too many wrong codes');
  });
});

describe('/start in a group chat', () => {
  it('does not let anyone claim a fresh install', async () => {
    getDb().exec('DELETE FROM users');
    getDb().prepare('INSERT INTO users (id, created_at) VALUES (1, 0)').run();

    await sendText('/start', UNREGISTERED_TELEGRAM_ID, 'group');

    expect(getDb().prepare('SELECT telegram_user_id FROM users WHERE id = 1').get()).toEqual({
      telegram_user_id: null,
    });
    expect(calls).toHaveLength(0);
  });

  it('keeps notifications of a registered user in their private chat', async () => {
    await sendText('/start', telegramId(OWNER), 'group');

    expect(getDb().prepare('SELECT telegram_chat_id FROM users WHERE id = ?').get(OWNER)).toEqual({
      telegram_chat_id: String(telegramId(OWNER)),
    });
    expect(calls).toHaveLength(0);
  });
});

describe('a Russian-speaking user', () => {
  const lastMessage = (): ApiCall | undefined => callsTo('sendMessage').at(-1);
  const keyboardLabels = (call: ApiCall | undefined): string[] => {
    const markup = call?.payload.reply_markup as { keyboard?: { text: string }[][] } | undefined;
    return (markup?.keyboard ?? []).flat().map((button) => button.text);
  };

  beforeEach(() => setSendGap(0));

  it('gets a notification and its buttons in their language', async () => {
    setUserLocale(OWNER, 'ru');
    const db = getDb();
    const subscriptionId = subscriptionOf(OWNER, 'Jobs');
    const sourceId = db
      .prepare("INSERT INTO sources (input, username, created_at) VALUES ('x', 'jobs', 0)")
      .run().lastInsertRowid;
    const matchId = Number(
      db
        .prepare(
          `INSERT INTO matches (subscription_id, source_id, tg_message_id, text, text_hash, link,
             message_date, matched_terms, created_at)
           VALUES (?, ?, 1, 'Looking for a developer', 'h', 'https://t.me/jobs/1', 0,
             '["developer"]', 0)`,
        )
        .run(subscriptionId, sourceId).lastInsertRowid,
    );

    await handleEvent(bot.api, {
      userId: OWNER,
      event: { type: 'new-match', subscriptionId, matchId, notify: true },
    });

    expect(lastMessage()?.payload.text).toContain('Сработало: developer');
    expect(inlineData(lastMessage())).toEqual([`match:read:${matchId}`]);

    await press(`match:read:${matchId}`);

    expect(callsTo('editMessageText')[0]?.payload.text).toContain('✓ Просмотрено · Jobs');
    expect(callsTo('answerCallbackQuery')[0]?.payload.text).toBe('Отмечено просмотренным');
  });

  it('gets the subscription list in their language', async () => {
    setUserLocale(OWNER, 'ru');
    subscriptionOf(OWNER, 'Consoles');

    await sendText('/subscriptions');

    expect(lastMessage()?.payload.text).toContain('🟢 Consoles — Активна');
  });

  it('switches with /language, along with the button below the chat', async () => {
    await sendText('/language');
    expect(inlineData(lastMessage())).toEqual(['lang:en', 'lang:ru']);

    await press('lang:ru');

    expect(localeOfUser(OWNER)).toBe('ru');
    expect(callsTo('editMessageText')[0]?.payload.text).toContain('теперь на русском');
    expect(keyboardLabels(lastMessage())).toEqual([SUBSCRIPTIONS_BUTTON.ru]);

    await press('lang:en');

    expect(localeOfUser(OWNER)).toBe('en');
    expect(keyboardLabels(lastMessage())).toEqual([SUBSCRIPTIONS_BUTTON.en]);
  });

  it('is answered about /stop in their language', async () => {
    await sendText('/stop');
    setUserLocale(OWNER, 'ru');
    await sendText('/stop');

    const [english, russian] = callsTo('sendMessage').map((call) => call.payload.text);
    expect(english).toContain('“silent”');
    expect(russian).toContain('переведите подписки в режим «тихо»');
  });
});
