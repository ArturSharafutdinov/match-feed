import { GrammyError, InlineKeyboard, type Context } from 'grammy';
import { findByTelegramId } from '../auth/users.js';
import type { UserRow } from '../db/types.js';
import { localeFromTag, type Locale } from '../i18n/locale.js';
import type { MatchMessage } from './botMatches.js';

/** Общее для обработчиков бота и доставки уведомлений. */

/** Telegram режет сообщения на 4096 символах; оставляем запас на разметку. */
export const MAX_MESSAGE = 3500;

/**
 * Зарегистрированный пользователь, написавший боту. В отличие от `resolveUser`,
 * ничего не создаёт и не занимает: управлять подписками может только тот, кто уже
 * вошёл по приглашению, а случайное сообщение не должно делать человека владельцем.
 */
export function registeredUser(ctx: Context): UserRow | undefined {
  return ctx.from ? findByTelegramId(String(ctx.from.id)) : undefined;
}

/** The sender's language: their account's, or their Telegram client's before they have one. */
export function localeOf(ctx: Context): Locale {
  return localeFromTag(registeredUser(ctx)?.locale ?? ctx.from?.language_code);
}

/** Вход и подписки только в личном чате: в группе кнопки нажмёт кто угодно, а ответ увидят все. */
export const isPrivate = (ctx: Context): boolean => ctx.chat?.type === 'private';

/**
 * Telegram отказывает, если новый текст и кнопки совпадают со старыми. Для нас это не ошибка.
 * Without `keyboard` the buttons under the message are removed.
 */
export async function edit(ctx: Context, text: string, keyboard?: InlineKeyboard): Promise<void> {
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

export const matchKeyboard = (message: MatchMessage): InlineKeyboard =>
  new InlineKeyboard().text(message.button.text, message.button.data);
