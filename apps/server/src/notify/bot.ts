import { Bot, GrammyError, InlineKeyboard, Keyboard, type Api, type Context } from 'grammy';
import { getConfig } from '../config.js';
import { markRead, markUnread, readableMatch } from '../db/matchesQuery.js';
import { getMatch, getSubscription } from '../db/repo.js';
import {
  chatIdForUser,
  findByTelegramId,
  registerWithInvite,
  resolveUser,
  type Identity,
} from '../auth/users.js';
import { confirmLogin, rejectLogin, requestLogin } from '../auth/session.js';
import { createAttemptLimiter } from './attemptLimiter.js';
import { loginConfirmMessage, parseLoginAction } from './botLogin.js';
import type { MatchRow, UserRow } from '../db/types.js';
import { listStatuses, setActive, type SetActiveResult } from '../subscriptions/state.js';
import {
  parseAction,
  renderSubscriptions,
  SUBSCRIPTIONS_BUTTON,
  type SubscriptionsView,
} from './botSubscriptions.js';
import {
  newMatchMessage,
  parseMatchAction,
  viewedMatchMessage,
  type MatchMessage,
} from './botMatches.js';
import { publish, subscribe, type AddressedEvent } from './feed.js';
import { enqueueSend } from './outbox.js';

/**
 * Телеграм-бот: вход в приложение и доставка уведомлений.
 *
 * Читать группы бот не может и не должен — этим занимается MTProto-клиент.
 * Здесь три вещи: подтверждение входа, отправка найденного адресату (с
 * кнопкой «Просмотрено» под каждой находкой) и управление подписками кнопками.
 */

/** Telegram режет сообщения на 4096 символах; оставляем запас на разметку. */
const MAX_MESSAGE = 3500;

/**
 * Постоянная кнопка внизу чата. Telegram позволяет одной клавиатуре быть на
 * сообщении, поэтому она приходит вместе с приветствием и остаётся в чате сама.
 */
const subscriptionsKeyboard = new Keyboard().text(SUBSCRIPTIONS_BUTTON).persistent().resized();

const SUBSCRIPTIONS_HINT = 'Подписки: кнопка внизу чата или команда /subscriptions.';

/** Wrong codes a user may send before /login stops answering for a while. */
export const MAX_BAD_CODES = 5;
const BAD_CODE_WINDOW_SEC = 5 * 60;

let bot: Bot | null = null;
let unsubscribe: (() => void) | null = null;

export function startBot(): void {
  const token = getConfig().TG_BOT_TOKEN;
  if (!token || bot) return;

  bot = new Bot(token);
  registerHandlers(bot);

  const { api } = bot;
  unsubscribe = subscribe((message) => void handleEvent(api, message));

  // Поллер — основная работа приложения, и проблема с ботом не должна его
  // останавливать. Без этого неверный токен или второй запущенный экземпляр
  // (Telegram отвечает 409) уронили бы весь процесс.
  void bot
    .start({
      onStart: () => {
        console.log('[bot] запущен');
        void publishCommands(bot);
      },
    })
    .catch((error: Error) => {
      console.error(`[bot] не удалось запустить: ${error.message}`);
      console.error('[bot] уведомления в телеграм отключены, поиск продолжает работать');
      unsubscribe?.();
      unsubscribe = null;
      bot = null;
    });
}

/** Меню команд бота. Список подписок идёт первым: им пользуются чаще остальных. */
export const BOT_COMMANDS = [
  { command: 'subscriptions', description: 'Мои подписки: статус и включение' },
  { command: 'login', description: 'Войти в приложение: /login и код' },
  { command: 'start', description: 'Начало работы' },
];

/** Команды попадают в меню бота. Сбой здесь не страшен: кнопка и ввод команды работают и без меню. */
async function publishCommands(target: Bot | null): Promise<void> {
  try {
    await target?.api.setMyCommands(BOT_COMMANDS);
  } catch (error) {
    console.error('[bot] не удалось обновить меню команд:', (error as Error).message);
  }
}

/** Все обработчики бота. Отдельной функцией, чтобы их можно было проверить на настоящем `Bot` без сети. */
export function registerHandlers(bot: Bot): void {
  /**
   * /start — вход в систему. Без аргумента отвечает подсказкой, с кодом
   * приглашения создаёт аккаунт. Открытой регистрации нет намеренно: все
   * пользователи делят один аккаунт-парсер и его лимиты.
   */
  bot.command('start', async (ctx) => {
    // In a group the sender's notifications would be re-pointed at that group.
    if (!isPrivate(ctx)) return;
    const identity = identityOf(ctx);
    if (!identity) return;

    const invite = ctx.match?.trim();
    const existing = resolveUser(identity);

    if (existing) {
      await ctx.reply(
        `С возвращением${existing.display_name ? `, ${existing.display_name}` : ''}. ` +
          `Чтобы войти в приложение, отправьте /login и код с экрана. ${SUBSCRIPTIONS_HINT}`,
        { reply_markup: subscriptionsKeyboard },
      );
      return;
    }

    if (!invite) {
      await ctx.reply(
        'Этот бот работает по приглашению. Попросите ссылку у владельца ' +
          'приложения и откройте её — аккаунт создастся автоматически.',
      );
      return;
    }

    const created = registerWithInvite(invite, identity);
    if (!created) {
      await ctx.reply('Приглашение недействительно или уже использовано.');
      return;
    }

    await ctx.reply(
      'Аккаунт создан. Откройте приложение, нажмите «Войти» и отправьте сюда ' +
        `/login с кодом, который увидите на экране. ${SUBSCRIPTIONS_HINT}`,
      { reply_markup: subscriptionsKeyboard },
    );
  });

  const badCodes = createAttemptLimiter(MAX_BAD_CODES, BAD_CODE_WINDOW_SEC);

  /**
   * /login <code> only asks: the session is granted by the confirm button, so a
   * code someone talked the user into sending is not enough on its own.
   */
  bot.command('login', async (ctx) => {
    if (!isPrivate(ctx)) return;
    const identity = identityOf(ctx);
    if (!identity) return;

    const user = resolveUser(identity);
    if (!user) {
      await ctx.reply('Сначала нужно зарегистрироваться по ссылке-приглашению.');
      return;
    }

    const code = ctx.match?.trim();
    if (!code) {
      await ctx.reply('Отправьте код с экрана: /login 123456');
      return;
    }

    if (badCodes.exhausted(user.id)) {
      await ctx.reply('Слишком много неверных кодов. Подождите несколько минут.');
      return;
    }

    if (!requestLogin(code, user.id)) {
      badCodes.fail(user.id);
      await ctx.reply('Код не подошёл: он мог устареть или уже быть использован. Запросите новый.');
      return;
    }

    const message = loginConfirmMessage(code);
    const keyboard = new InlineKeyboard()
      .text(message.confirm.text, message.confirm.data)
      .row()
      .text(message.reject.text, message.reject.data);
    await ctx.reply(message.text, { reply_markup: keyboard });
  });

  /** Confirm and reject buttons under the login request. */
  bot.callbackQuery(/^login:/, handleLoginButton);

  bot.command('stop', async (ctx) => {
    await ctx.reply(
      'Чтобы перестать получать уведомления, переведите группы поиска в режим ' +
        '«тихо» в настройках приложения.',
    );
  });

  /** Список подписок: команда и постоянная кнопка внизу чата ведут в одно место. */
  bot.command('subscriptions', showSubscriptions);
  bot.hears(SUBSCRIPTIONS_BUTTON, showSubscriptions);

  /** Нажатия на кнопки списка: включить, выключить, обновить. */
  bot.callbackQuery(/^sub:/, handleSubscriptionsButton);

  /** Кнопки под находкой: просмотрено и вернуть. */
  bot.callbackQuery(/^match:/, handleMatchButton);

  // Ошибка внутри обработчика не должна ронять опрос обновлений.
  bot.catch((error) => console.error('[bot] ошибка обработчика:', error.message));
}

/**
 * Зарегистрированный пользователь, написавший боту. В отличие от `resolveUser`,
 * ничего не создаёт и не занимает: управлять подписками может только тот, кто уже
 * вошёл по приглашению, а случайное сообщение не должно делать человека владельцем.
 */
function registeredUser(ctx: Context): UserRow | undefined {
  return ctx.from ? findByTelegramId(String(ctx.from.id)) : undefined;
}

/** Вход и подписки только в личном чате: в группе кнопки нажмёт кто угодно, а ответ увидят все. */
const isPrivate = (ctx: Context): boolean => ctx.chat?.type === 'private';

async function showSubscriptions(ctx: Context): Promise<void> {
  if (!isPrivate(ctx)) return;

  const user = registeredUser(ctx);
  if (!user) {
    await ctx.reply('Сначала нужно зарегистрироваться по ссылке-приглашению.');
    return;
  }

  const view = renderSubscriptions(listStatuses(user.id));
  await ctx.reply(view.text, { reply_markup: keyboardOf(view) });
}

async function handleLoginButton(ctx: Context): Promise<void> {
  let toast: string | undefined;

  try {
    if (!isPrivate(ctx)) return;

    const user = registeredUser(ctx);
    if (!user) {
      toast = 'Сначала нужно зарегистрироваться по ссылке-приглашению.';
      return;
    }

    const action = parseLoginAction(ctx.callbackQuery?.data ?? '');
    if (!action) return;

    if (!action.confirm) {
      rejectLogin(action.code, user.id);
      await edit(
        ctx,
        'Вход отклонён, код больше не действует. Если это были вы, обновите страницу входа и получите новый.',
      );
      return;
    }

    if (!confirmLogin(action.code, user.id)) {
      await edit(ctx, 'Код устарел или уже использован. Запросите новый на странице входа.');
      return;
    }

    await edit(ctx, '✓ Вход подтверждён.');
    await ctx.reply(
      `Подтверждено. Возвращайтесь в браузер — вход выполнен. ${SUBSCRIPTIONS_HINT}`,
      {
        reply_markup: subscriptionsKeyboard,
      },
    );
  } finally {
    await ctx.answerCallbackQuery({ text: toast }).catch(() => undefined);
  }
}

async function handleSubscriptionsButton(ctx: Context): Promise<void> {
  // Нажатие нужно подтверждать всегда: иначе у кнопки в клиенте крутится индикатор.
  let toast: string | undefined;

  try {
    if (!isPrivate(ctx)) return;

    const user = registeredUser(ctx);
    if (!user) {
      toast = 'Сначала нужно зарегистрироваться по ссылке-приглашению.';
      return;
    }

    const action = parseAction(ctx.callbackQuery?.data ?? '');
    if (!action) return;

    if (action.type === 'set') {
      toast = describe(setActive(user.id, action.subscriptionId, action.active), action.active);
    }

    // Сообщение перерисовывается всегда, а не только после изменения: после устаревшей
    // кнопки или удалённой подписки человек должен увидеть, как всё есть на самом деле.
    const view = renderSubscriptions(listStatuses(user.id));
    await edit(ctx, view.text, keyboardOf(view));
  } finally {
    await ctx.answerCallbackQuery({ text: toast }).catch(() => undefined);
  }
}

function describe(result: SetActiveResult, wanted: boolean): string {
  if (!result.ok) {
    return result.reason === 'paused_by_owner'
      ? 'Подписку приостановил владелец'
      : 'Подписка не найдена: её могли удалить или закрыть доступ';
  }
  if (!result.changed) return wanted ? 'Подписка уже включена' : 'Подписка уже выключена';
  return wanted ? 'Подписка включена' : 'Подписка выключена';
}

async function handleMatchButton(ctx: Context): Promise<void> {
  let toast: string | undefined;

  try {
    if (!isPrivate(ctx)) return;

    const user = registeredUser(ctx);
    if (!user) {
      toast = 'Сначала нужно зарегистрироваться по ссылке-приглашению.';
      return;
    }

    const action = parseMatchAction(ctx.callbackQuery?.data ?? '');
    if (!action) return;

    // Данные кнопки приходят от клиента: чужую находку по номеру не показываем.
    const match = readableMatch(action.matchId, user.id);
    if (!match) {
      toast = 'Объявление недоступно: его удалили из архива или закрыли доступ';
      return;
    }

    if (action.read) markRead(match.id, user.id);
    else markUnread(match.id, user.id);
    publish({ type: 'read-changed', subscriptionId: match.subscription_id }, user.id);
    toast = action.read ? 'Отмечено просмотренным' : 'Вернул в новые';

    const name = getSubscription(match.subscription_id)?.name;
    const message = action.read ? viewedMatchMessage(match, name) : newMatchMessage(match, name);
    await edit(ctx, message.text, matchKeyboard(message));
  } finally {
    await ctx.answerCallbackQuery({ text: toast }).catch(() => undefined);
  }
}

/**
 * Telegram отказывает, если новый текст и кнопки совпадают со старыми. Для нас это не ошибка.
 * Without `keyboard` the buttons under the message are removed.
 */
async function edit(ctx: Context, text: string, keyboard?: InlineKeyboard): Promise<void> {
  try {
    await ctx.editMessageText(text.slice(0, MAX_MESSAGE), {
      reply_markup: keyboard,
      link_preview_options: { is_disabled: true },
    });
  } catch (error) {
    if (error instanceof GrammyError && /message is not modified/i.test(error.description)) return;
    throw error;
  }
}

const matchKeyboard = (message: MatchMessage): InlineKeyboard =>
  new InlineKeyboard().text(message.button.text, message.button.data);

function keyboardOf(view: SubscriptionsView): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  view.rows.forEach((row, index) => {
    if (index > 0) keyboard.row();
    for (const button of row) keyboard.text(button.text, button.data);
  });
  return keyboard;
}

export async function stopBot(): Promise<void> {
  unsubscribe?.();
  unsubscribe = null;
  if (!bot) return;
  await bot.stop();
  bot = null;
}

function identityOf(ctx: Context): Identity | null {
  if (!ctx.from || !ctx.chat) return null;
  const name = [ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(' ');
  return {
    telegramUserId: String(ctx.from.id),
    telegramChatId: String(ctx.chat.id),
    displayName: name || ctx.from.username || null,
  };
}

export async function handleEvent(api: Api, { userId, event }: AddressedEvent): Promise<void> {
  if (event.type !== 'new-match' && event.type !== 'digest') return;
  if (event.type === 'new-match' && !event.notify) return;
  // Уведомления всегда адресные: без получателя слать некому.
  if (userId === null) return;

  // Адресат — тот, кому адресовано событие: у владельца и у каждого участника
  // подписки свой чат и свои настройки доставки.
  const chatId = chatIdForUser(userId);
  if (!chatId) return;

  // Сводка — это пачка отдельных сообщений: у каждой находки своя кнопка.
  const ids = event.type === 'digest' ? event.matchIds : [event.matchId];
  const sent = ids.map((id) => {
    const match = getMatch(id);
    return match ? send(api, chatId, match) : Promise.resolve();
  });

  // Проблемы с ботом не должны ронять поллер: он и есть основная работа.
  for (const result of await Promise.allSettled(sent)) {
    if (result.status === 'rejected') {
      console.error('[bot] не удалось отправить:', (result.reason as Error).message);
    }
  }
}

function send(api: Api, chatId: string, match: MatchRow): Promise<void> {
  const message = newMatchMessage(match, getSubscription(match.subscription_id)?.name);
  return enqueueSend(chatId, () =>
    api.sendMessage(chatId, message.text.slice(0, MAX_MESSAGE), {
      reply_markup: matchKeyboard(message),
      link_preview_options: { is_disabled: true },
    }),
  );
}
