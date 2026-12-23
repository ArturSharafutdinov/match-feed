import { InlineKeyboard, type Bot, type Context } from 'grammy';
import { registerWithInvite, resolveUser, type Identity } from '../auth/users.js';
import { confirmLogin, rejectLogin, requestLogin } from '../auth/session.js';
import { createAttemptLimiter } from './attemptLimiter.js';
import {
  edit,
  isPrivate,
  localeOf,
  registeredUser,
  sharedText,
  subscriptionsKeyboard,
} from './botHelpers.js';
import { loginConfirmMessage, parseLoginAction } from './botLogin.js';

/** Registration by invite and logging in to the app through the bot. */

const en = {
  welcomeBack: (name: string | null) =>
    `Welcome back${name ? `, ${name}` : ''}. ` +
    'To sign in to the app, send /login and the code from the screen.',
  inviteOnly:
    'This bot is invite-only. Ask the owner of the app for a link and open it: ' +
    'your account will be created automatically.',
  badInvite: 'This invite is invalid or has already been used.',
  accountCreated:
    'Account created. Open the app and send /login here with the code you see on the screen.',
  sendCode: 'Send the code from the screen: /login 123456',
  tooManyCodes: 'Too many wrong codes. Wait a few minutes.',
  wrongCode: 'That code did not work: it may have expired or already been used. Request a new one.',
  rejected:
    'Sign-in rejected, the code no longer works. If this was you, reload the sign-in page ' +
    'to get a new one.',
  expired: 'The code has expired or has already been used. Request a new one on the sign-in page.',
  confirmed: '✓ Sign-in confirmed.',
  backToBrowser: 'Confirmed. Go back to your browser: you are signed in.',
};

const ru: typeof en = {
  welcomeBack: (name) =>
    `С возвращением${name ? `, ${name}` : ''}. ` +
    'Чтобы войти в приложение, отправьте /login и код с экрана.',
  inviteOnly:
    'Этот бот работает по приглашению. Попросите ссылку у владельца ' +
    'приложения и откройте её — аккаунт создастся автоматически.',
  badInvite: 'Приглашение недействительно или уже использовано.',
  accountCreated:
    'Аккаунт создан. Откройте приложение и отправьте сюда /login с кодом, ' +
    'который увидите на экране.',
  sendCode: 'Отправьте код с экрана: /login 123456',
  tooManyCodes: 'Слишком много неверных кодов. Подождите несколько минут.',
  wrongCode: 'Код не подошёл: он мог устареть или уже быть использован. Запросите новый.',
  rejected:
    'Вход отклонён, код больше не действует. Если это были вы, обновите страницу входа и получите новый.',
  expired: 'Код устарел или уже использован. Запросите новый на странице входа.',
  confirmed: '✓ Вход подтверждён.',
  backToBrowser: 'Подтверждено. Возвращайтесь в браузер — вход выполнен.',
};

const loginText = { en, ru };

/** Wrong codes a user may send before /login stops answering for a while. */
export const MAX_BAD_CODES = 5;
const BAD_CODE_WINDOW_SEC = 5 * 60;

/** /start, /login and the login confirmation buttons. */
export function registerLoginHandlers(bot: Bot): void {
  /**
   * /start creates an account when given an invite code; without one, a stranger only
   * gets an explanation. There is deliberately no open registration: all users
   * share one reader account and its Telegram limits.
   */
  bot.command('start', async (ctx) => {
    // In a group the sender's notifications would be re-pointed at that group.
    if (!isPrivate(ctx)) return;
    const identity = identityOf(ctx);
    if (!identity) return;

    const invite = ctx.match?.trim();
    const existing = resolveUser(identity);

    if (existing) {
      const locale = localeOf(ctx);
      const greeting = loginText[locale].welcomeBack(existing.display_name);
      await ctx.reply(`${greeting} ${sharedText[locale].subscriptionsHint}`, {
        reply_markup: subscriptionsKeyboard(locale),
      });
      return;
    }

    if (!invite) {
      await ctx.reply(loginText[localeOf(ctx)].inviteOnly);
      return;
    }

    const created = registerWithInvite(invite, identity);
    if (!created) {
      await ctx.reply(loginText[localeOf(ctx)].badInvite);
      return;
    }

    const locale = localeOf(ctx);
    await ctx.reply(`${loginText[locale].accountCreated} ${sharedText[locale].subscriptionsHint}`, {
      reply_markup: subscriptionsKeyboard(locale),
    });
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
    const locale = localeOf(ctx);
    const t = loginText[locale];
    if (!user) {
      await ctx.reply(sharedText[locale].registerFirst);
      return;
    }

    const code = ctx.match?.trim();
    if (!code) {
      await ctx.reply(t.sendCode);
      return;
    }

    if (badCodes.exhausted(user.id)) {
      await ctx.reply(t.tooManyCodes);
      return;
    }

    if (!requestLogin(code, user.id)) {
      badCodes.fail(user.id);
      await ctx.reply(t.wrongCode);
      return;
    }

    const message = loginConfirmMessage(code, locale);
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

    const locale = localeOf(ctx);
    const t = loginText[locale];
    const user = registeredUser(ctx);
    if (!user) {
      toast = sharedText[locale].registerFirst;
      return;
    }

    const action = parseLoginAction(ctx.callbackQuery?.data ?? '');
    if (!action) return;

    if (!action.confirm) {
      rejectLogin(action.code, user.id);
      await edit(ctx, t.rejected);
      return;
    }

    if (!confirmLogin(action.code, user.id)) {
      await edit(ctx, t.expired);
      return;
    }

    await edit(ctx, t.confirmed);
    await ctx.reply(`${t.backToBrowser} ${sharedText[locale].subscriptionsHint}`, {
      reply_markup: subscriptionsKeyboard(locale),
    });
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
