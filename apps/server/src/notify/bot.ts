import { Bot, GrammyError, InlineKeyboard, Keyboard, type Context } from 'grammy';
import { getConfig } from '../config.js';
import { getMatch, getSubscription } from '../db/repo.js';
import {
  chatIdForUser,
  findByTelegramId,
  registerWithInvite,
  resolveUser,
  type Identity,
} from '../auth/users.js';
import { claimLoginCode } from '../auth/session.js';
import type { MatchRow, UserRow } from '../db/types.js';
import { listStatuses, setActive, type SetActiveResult } from '../subscriptions/state.js';
import {
  parseAction,
  renderSubscriptions,
  SUBSCRIPTIONS_BUTTON,
  type SubscriptionsView,
} from './botSubscriptions.js';
import { subscribe, type AddressedEvent } from './feed.js';

/**
 * Телеграм-бот: вход в приложение и доставка уведомлений.
 *
 * Читать группы бот не может и не должен — этим занимается MTProto-клиент.
 * Здесь три вещи: подтверждение кода входа, отправка найденного адресату
 * и управление подписками кнопками (список со статусом, включить и выключить).
 */

/** Telegram режет сообщения на 4096 символах; оставляем запас на разметку. */
const MAX_MESSAGE = 3500;

/**
 * Постоянная кнопка внизу чата. Telegram позволяет одной клавиатуре быть на
 * сообщении, поэтому она приходит вместе с приветствием и остаётся в чате сама.
 */
const subscriptionsKeyboard = new Keyboard().text(SUBSCRIPTIONS_BUTTON).persistent().resized();

const SUBSCRIPTIONS_HINT = 'Подписки: кнопка внизу чата или команда /subscriptions.';

let bot: Bot | null = null;
let unsubscribe: (() => void) | null = null;

export function startBot(): void {
  const token = getConfig().TG_BOT_TOKEN;
  if (!token || bot) return;

  bot = new Bot(token);
  registerHandlers(bot);

  unsubscribe = subscribe((message) => void handleEvent(message));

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

  /** /login <код> — подтверждение входа, показанного в браузере. */
  bot.command('login', async (ctx) => {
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

    const ok = claimLoginCode(code, user.id);
    await ctx.reply(
      ok
        ? `Подтверждено. Возвращайтесь в браузер — вход выполнен. ${SUBSCRIPTIONS_HINT}`
        : 'Код не подошёл: он мог устареть или уже быть использован. Запросите новый.',
      ok ? { reply_markup: subscriptionsKeyboard } : undefined,
    );
  });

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

/** Подписками управляют только в личном чате: в группе кнопки нажмёт кто угодно, а ответ увидят все. */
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
    await editSubscriptions(ctx, view);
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

/** Telegram отказывает, если новый текст и кнопки совпадают со старыми. Для нас это не ошибка. */
async function editSubscriptions(ctx: Context, view: SubscriptionsView): Promise<void> {
  try {
    await ctx.editMessageText(view.text, { reply_markup: keyboardOf(view) });
  } catch (error) {
    if (error instanceof GrammyError && /message is not modified/i.test(error.description)) return;
    throw error;
  }
}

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

async function handleEvent({ userId, event }: AddressedEvent): Promise<void> {
  if (!bot) return;
  // Уведомления всегда адресные: без получателя слать некому.
  if (userId === null) return;

  try {
    if (event.type === 'new-match' && event.notify) {
      const match = getMatch(event.matchId);
      // Адресат — тот, кому адресовано событие: у владельца и у каждого участника
      // подписки свой чат и свои настройки доставки.
      const chatId = chatIdForUser(userId);
      if (match && chatId) await send(chatId, formatMatch(match));
      return;
    }

    if (event.type === 'digest') {
      const chatId = chatIdForUser(userId);
      if (!chatId) return;

      const matches = event.matchIds
        .map((id) => getMatch(id))
        .filter((match): match is MatchRow => match !== undefined);
      if (matches.length > 0) await send(chatId, formatDigest(event.subscriptionId, matches));
    }
  } catch (error) {
    // Проблемы с ботом не должны ронять поллер: он и есть основная работа.
    console.error('[bot] не удалось отправить:', (error as Error).message);
  }
}

async function send(chatId: string, text: string): Promise<void> {
  await bot?.api.sendMessage(chatId, text.slice(0, MAX_MESSAGE), {
    link_preview_options: { is_disabled: true },
  });
}

function formatMatch(match: MatchRow): string {
  const group = getSubscription(match.subscription_id);
  const terms = (JSON.parse(match.matched_terms) as string[]).join(', ');

  return [
    group ? `🔔 ${group.name}` : '🔔 Новое совпадение',
    terms ? `Сработало: ${terms}` : null,
    '',
    trim(match.text, 600),
    '',
    match.link,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

function formatDigest(subscriptionId: number, matches: MatchRow[]): string {
  const group = getSubscription(subscriptionId);
  const header = `📋 ${group?.name ?? 'Группа поиска'}: ${matches.length} новых`;
  const lines = matches.map((match, index) => `${index + 1}. ${trim(match.text, 160)}\n${match.link}`);
  return [header, '', ...lines].join('\n\n');
}

function trim(text: string, limit: number): string {
  const single = text.replace(/\s+/g, ' ').trim();
  return single.length > limit ? `${single.slice(0, limit)}…` : single;
}
