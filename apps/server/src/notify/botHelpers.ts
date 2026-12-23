import { GrammyError, InlineKeyboard, Keyboard, type Context } from 'grammy';
import { findByTelegramId } from '../auth/users.js';
import type { UserRow } from '../db/types.js';
import { localeFromTag, type Locale } from '../i18n/locale.js';
import type { MatchMessage } from './botMatches.js';
import { SUBSCRIPTIONS_BUTTON } from './botSubscriptions.js';

/** Shared by the bot handlers and notification delivery. */

const en = {
  registerFirst: 'Register with an invite link first.',
  subscriptionsHint: 'Subscriptions: use the button below the chat or the /subscriptions command.',
};

const ru: typeof en = {
  registerFirst: 'Сначала нужно зарегистрироваться по ссылке-приглашению.',
  subscriptionsHint: 'Подписки: кнопка внизу чата или команда /subscriptions.',
};

export const sharedText = { en, ru };

/** Telegram limits a message to 4096 characters; this leaves a margin. */
export const MAX_MESSAGE = 3500;

/**
 * The registered user who wrote to the bot. Unlike `resolveUser`, this creates and
 * claims nothing: only someone who has already joined may manage subscriptions, and
 * a stray message must not make its sender the owner.
 */
export function registeredUser(ctx: Context): UserRow | undefined {
  return ctx.from ? findByTelegramId(String(ctx.from.id)) : undefined;
}

/** The sender's language: their account's, or their Telegram client's before they have one. */
export function localeOf(ctx: Context): Locale {
  return localeFromTag(registeredUser(ctx)?.locale ?? ctx.from?.language_code);
}

/**
 * Login and subscriptions work in a private chat only: in a group anyone could
 * press the buttons, and everyone would see the reply.
 */
export const isPrivate = (ctx: Context): boolean => ctx.chat?.type === 'private';

/**
 * Telegram rejects an edit that changes neither text nor buttons; that is not an
 * error here. Without `keyboard` the buttons under the message are removed.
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

/**
 * The persistent button below the chat. A message can carry only one keyboard, so
 * this one comes with a greeting and then stays in the chat by itself.
 */
export const subscriptionsKeyboard = (locale: Locale): Keyboard =>
  new Keyboard().text(SUBSCRIPTIONS_BUTTON[locale]).persistent().resized();
