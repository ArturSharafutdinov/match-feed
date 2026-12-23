import { InlineKeyboard, Keyboard, type Bot, type Context } from 'grammy';
import { registerWithInvite, resolveUser, type Identity } from '../auth/users.js';
import { confirmLogin, rejectLogin, requestLogin } from '../auth/session.js';
import { createAttemptLimiter } from './attemptLimiter.js';
import { edit, isPrivate, registeredUser } from './botHelpers.js';
import { loginConfirmMessage, parseLoginAction } from './botLogin.js';
import { SUBSCRIPTIONS_BUTTON } from './botSubscriptions.js';

/** Регистрация по приглашению и вход в приложение через бота. */

/**
 * Постоянная кнопка внизу чата. Telegram позволяет одной клавиатуре быть на
 * сообщении, поэтому она приходит вместе с приветствием и остаётся в чате сама.
 */
const subscriptionsKeyboard = new Keyboard().text(SUBSCRIPTIONS_BUTTON).persistent().resized();

const SUBSCRIPTIONS_HINT = 'Подписки: кнопка внизу чата или команда /subscriptions.';

/** Wrong codes a user may send before /login stops answering for a while. */
export const MAX_BAD_CODES = 5;
const BAD_CODE_WINDOW_SEC = 5 * 60;

/** /start, /login и кнопки подтверждения входа. */
export function registerLoginHandlers(bot: Bot): void {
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

function identityOf(ctx: Context): Identity | null {
  if (!ctx.from || !ctx.chat) return null;
  const name = [ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(' ');
  return {
    telegramUserId: String(ctx.from.id),
    telegramChatId: String(ctx.chat.id),
    displayName: name || ctx.from.username || null,
    languageCode: ctx.from.language_code,
  };
}
